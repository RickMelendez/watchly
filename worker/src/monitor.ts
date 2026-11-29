import { emailConfigured, sendAlertEmail } from "./email.ts";
import type { AppEnv } from "./env.ts";
import { MIN_CHECK_INTERVAL_SECONDS, sqlDaysAgo, toSqlTime, transitionFor } from "./schedule.ts";
import { parseMonitorUrl, resolveHost } from "./ssrf.ts";

const MAX_SITES_PER_RUN = 8;
const MAX_CONCURRENT_CHECKS = 6;
// Leaves room under the Free plan's 50 subrequests, including a few alert emails.
const SUBREQUEST_BUDGET = 40;
const FETCH_TIMEOUT_MS = 5_000;
const MAX_REDIRECTS = 2;
const METRIC_RETENTION_DAYS = 30;
const ALERT_RETENTION_DAYS = 90;
// shortcut: delete caps stay small so pruning cannot spend the daily 100k D1 writes.
// Raise them if the database plan allows more writes.
const PRUNE_METRICS_PER_RUN = 40;
const PRUNE_ALERTS_PER_RUN = 20;

type Budget = { left: number };

type DueSite = {
  id: number;
  url: string;
  name: string;
  email: string;
  lastUptime: number | null;
};

type Outcome = "up" | "down" | "blocked" | "skip" | "deferred";

type Attempt = {
  site: DueSite;
  outcome: Outcome;
  responseTime: number;
};

type Outbound = { to: string; subject: string; text: string };

export async function runChecks(env: AppEnv, now = new Date()): Promise<number> {
  const checkedAt = toSqlTime(now);
  const sites = await selectDueSites(env.DB, MAX_SITES_PER_RUN);
  const budget: Budget = { left: SUBREQUEST_BUDGET };
  const attempts: Attempt[] = [];
  await mapPool(sites, MAX_CONCURRENT_CHECKS, async (site) => {
    attempts.push(await checkSite(site, budget));
  });
  const statements = buildWrites(env.DB, attempts, checkedAt, now);
  if (statements.length > 0) await env.DB.batch(statements);
  await sendEmails(env, attempts, budget);
  const completed = attempts.filter((attempt) => attempt.outcome !== "deferred").length;
  console.log(JSON.stringify({ message: "checks finished", due: sites.length, completed }));
  return completed;
}

async function selectDueSites(db: D1Database, limit: number): Promise<DueSite[]> {
  // The bound interval is MIN_CHECK_INTERVAL_SECONDS, same rule as checkIntervalSeconds.
  const { results } = await db.prepare(`
    SELECT w.id, w.url, w.name, u.email,
      (
        SELECT m.uptime FROM metrics m
        WHERE m.website_id = w.id
        ORDER BY m.checked_at DESC, m.id DESC
        LIMIT 1
      ) AS last_uptime
    FROM websites w
    JOIN users u ON u.id = w.user_id
    WHERE w.last_checked_at IS NULL
       OR (strftime('%s','now') - strftime('%s', w.last_checked_at))
            >= CASE WHEN w.frequency < ? THEN ? ELSE w.frequency END
    ORDER BY w.last_checked_at IS NOT NULL, w.last_checked_at
    LIMIT ?
  `).bind(MIN_CHECK_INTERVAL_SECONDS, MIN_CHECK_INTERVAL_SECONDS, limit).all<DueRow>();
  return (results ?? []).map((row) => ({
    id: row.id,
    url: row.url,
    name: row.name,
    email: row.email,
    lastUptime: row.last_uptime,
  }));
}

async function checkSite(site: DueSite, budget: Budget): Promise<Attempt> {
  try {
    const screened = await screen(site.url, budget);
    if (screened.kind !== "public") return { site, outcome: screened.kind, responseTime: 0 };
    return await probe(site, screened.url, budget);
  } catch (error) {
    console.error(JSON.stringify({
      message: "check failed",
      websiteId: site.id,
      error: error instanceof Error ? error.message : "unknown error",
    }));
    return { site, outcome: "deferred", responseTime: 0 };
  }
}

async function screen(raw: string, budget: Budget): Promise<{ kind: "public"; url: string } | { kind: Outcome }> {
  const parsed = parseMonitorUrl(raw);
  if (parsed.kind === "invalid" || parsed.kind === "blocked") return { kind: "blocked" };
  if (parsed.kind === "ip") return { kind: "public", url: parsed.url };
  const dns = await resolveName(parsed.hostname, budget);
  if (dns === "deferred") return { kind: "deferred" };
  if (dns === "public") return { kind: "public", url: parsed.url };
  if (dns === "blocked") return { kind: "blocked" };
  if (dns === "nxdomain") return { kind: "down" };
  return { kind: "skip" };
}

async function resolveName(
  host: string,
  budget: Budget,
): Promise<"public" | "blocked" | "nxdomain" | "unavailable" | "deferred"> {
  // Reserve both lookups up front. A blocked A record returns before AAAA,
  // so the second slot is unused in that case.
  if (budget.left < 2) return "deferred";
  budget.left -= 2;
  return resolveHost(host);
}

async function probe(site: DueSite, startUrl: string, budget: Budget): Promise<Attempt> {
  let current = startUrl;
  const started = Date.now();
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (hop > 0) {
      const next = await screen(current, budget);
      if (next.kind !== "public") return { site, outcome: next.kind, responseTime: 0 };
      current = next.url;
    }
    if (!take(budget)) return { site, outcome: "deferred", responseTime: 0 };
    const response = await fetchChecked(current);
    if (!response) return { site, outcome: "down", responseTime: 0 };
    const location = response.headers.get("location");
    const status = response.status;
    await response.body?.cancel();
    if (status >= 300 && status < 400 && location && hop < MAX_REDIRECTS) {
      try {
        current = new URL(location, current).href;
      } catch {
        return { site, outcome: "down", responseTime: 0 };
      }
      continue;
    }
    const up = status >= 200 && status < 400;
    return { site, outcome: up ? "up" : "down", responseTime: Date.now() - started };
  }
  return { site, outcome: "down", responseTime: Date.now() - started };
}

async function fetchChecked(url: string): Promise<Response | null> {
  try {
    // shortcut: DNS is checked, then fetch resolves the name again, so a rebinding
    // race between the two is not closed. Pin the address if the runtime allows it.
    return await fetch(url, {
      method: "GET",
      redirect: "manual",
      cache: "no-store",
      headers: { "user-agent": "WatchlyMonitor/1.0" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    // A refused connection is downtime. The metric is still written by the caller.
    return null;
  }
}

function buildWrites(db: D1Database, attempts: Attempt[], checkedAt: string, now: Date): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = [];
  for (const attempt of attempts) {
    if (attempt.outcome === "deferred") continue;
    statements.push(
      db.prepare("UPDATE websites SET last_checked_at = ? WHERE id = ?").bind(checkedAt, attempt.site.id),
    );
    if (attempt.outcome === "skip") continue;
    const uptime = attempt.outcome === "up" ? 1 : 0;
    statements.push(db.prepare(
      "INSERT INTO metrics (website_id, response_time, uptime, checked_at) VALUES (?, ?, ?, ?)",
    ).bind(attempt.site.id, attempt.responseTime, uptime, checkedAt));
    statements.push(...alertWrites(db, attempt, uptime, checkedAt));
  }
  statements.push(db.prepare(`
    DELETE FROM metrics WHERE id IN (
      SELECT id FROM metrics WHERE checked_at < ? LIMIT ?
    )
  `).bind(sqlDaysAgo(METRIC_RETENTION_DAYS, now), PRUNE_METRICS_PER_RUN));
  statements.push(db.prepare(`
    DELETE FROM alerts WHERE id IN (
      SELECT id FROM alerts WHERE checked_at < ? LIMIT ?
    )
  `).bind(sqlDaysAgo(ALERT_RETENTION_DAYS, now), PRUNE_ALERTS_PER_RUN));
  return statements;
}

function alertWrites(db: D1Database, attempt: Attempt, uptime: number, checkedAt: string): D1PreparedStatement[] {
  const transition = transitionFor(attempt.site.lastUptime, uptime);
  if (transition === "down") {
    const message = attempt.outcome === "blocked"
      ? "Check blocked because the URL is not public"
      : "Website is down";
    return [insertAlert(db, attempt.site.id, "Website Down", "unresolved", message, checkedAt)];
  }
  if (transition !== "up") return [];
  return [
    db.prepare(`
      UPDATE alerts SET status = 'resolved'
      WHERE website_id = ? AND alert_type = 'Website Down' AND status = 'unresolved'
    `).bind(attempt.site.id),
    insertAlert(db, attempt.site.id, "Website Up", "resolved", "Website is back up", checkedAt),
  ];
}

function insertAlert(
  db: D1Database,
  websiteId: number,
  alertType: string,
  status: string,
  message: string,
  checkedAt: string,
): D1PreparedStatement {
  return db.prepare(`
    INSERT INTO alerts (website_id, alert_type, status, message, checked_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind(websiteId, alertType, status, message, checkedAt);
}

async function sendEmails(env: AppEnv, attempts: Attempt[], budget: Budget): Promise<void> {
  if (!emailConfigured(env)) return;
  for (const mail of emailsFor(attempts)) {
    if (!take(budget)) {
      console.error(JSON.stringify({ message: "skipped alert email, subrequest budget" }));
      return;
    }
    try {
      await sendAlertEmail(env, mail.to, mail.subject, mail.text);
    } catch (error) {
      console.error(JSON.stringify({
        message: "alert email failed",
        error: error instanceof Error ? error.message : "unknown error",
      }));
    }
  }
}

function emailsFor(attempts: Attempt[]): Outbound[] {
  const emails: Outbound[] = [];
  for (const attempt of attempts) {
    const uptime = attempt.outcome === "up" ? 1 : 0;
    if (attempt.outcome !== "up" && attempt.outcome !== "down") continue;
    const transition = transitionFor(attempt.site.lastUptime, uptime);
    if (!transition) continue;
    const down = transition === "down";
    emails.push({
      to: attempt.site.email,
      subject: down ? `Watchly: ${attempt.site.name} is down` : `Watchly: ${attempt.site.name} is back up`,
      text: down
        ? `${attempt.site.url} failed its uptime check.`
        : `${attempt.site.url} is responding again.`,
    });
  }
  return emails;
}

function take(budget: Budget): boolean {
  if (budget.left < 1) return false;
  budget.left -= 1;
  return true;
}

async function mapPool<T>(items: T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  if (items.length === 0) return;
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      await task(items[index]);
    }
  });
  await Promise.all(workers);
}

type DueRow = {
  id: number;
  url: string;
  name: string;
  email: string;
  last_uptime: number | null;
};
