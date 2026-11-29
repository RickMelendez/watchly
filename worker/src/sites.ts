import type { AuthUser } from "./auth.ts";
import type { AppEnv } from "./env.ts";
import { HttpError, json, positiveInt, readJson, textField } from "./http.ts";
import {
  DEFAULT_FREQUENCY_SECONDS,
  MAX_FREQUENCY_SECONDS,
  MIN_FREQUENCY_SECONDS,
  fromSqlTime,
} from "./schedule.ts";
import { parseMonitorUrl, resolveHost } from "./ssrf.ts";

const MAX_NAME_LENGTH = 100;
const METRIC_LIMIT_DEFAULT = 10;
const METRIC_LIMIT_MAX = 100;
const ALERT_LIST_LIMIT = 200;

export async function listWebsites(env: AppEnv, user: AuthUser): Promise<Response> {
  const { results } = await env.DB.prepare(`
    SELECT w.id, w.url, w.name, w.frequency,
           COALESCE(m.uptime, 0) AS uptime,
           COALESCE(m.response_time, 0) AS response_time
    FROM websites w
    LEFT JOIN metrics m ON m.id = (
      SELECT id FROM metrics WHERE website_id = w.id
      ORDER BY checked_at DESC, id DESC LIMIT 1
    )
    WHERE w.user_id = ?
    ORDER BY w.id
  `).bind(user.id).all();
  return json(results ?? []);
}

export async function addWebsite(request: Request, env: AppEnv, user: AuthUser): Promise<Response> {
  const body = await readJson(request);
  const name = textField(body.name);
  const rawUrl = textField(body.url);
  if (!name || !rawUrl) throw new HttpError(400, "Missing required fields");
  if (name.length > MAX_NAME_LENGTH) throw new HttpError(400, "Name must be 100 characters or fewer");
  const frequency = frequencySeconds(body.frequency);
  const url = await publicUrl(rawUrl);
  const inserted = await env.DB.prepare(
    "INSERT INTO websites (user_id, url, name, frequency) VALUES (?, ?, ?, ?)",
  ).bind(user.id, url, name, frequency).run();
  return json({
    message: "Website added successfully",
    website: {
      id: inserted.meta.last_row_id,
      user_id: user.id,
      url,
      name,
      frequency,
    },
  }, 201);
}

export async function deleteWebsite(env: AppEnv, user: AuthUser, websiteId: number): Promise<Response> {
  const deleted = await env.DB.prepare(
    "DELETE FROM websites WHERE id = ? AND user_id = ?",
  ).bind(websiteId, user.id).run();
  if (deleted.meta.changes === 0) throw new HttpError(404, "Website not found or unauthorized");
  return json({ message: "Website deleted successfully" });
}

export async function listMetrics(url: URL, env: AppEnv, user: AuthUser): Promise<Response> {
  const websiteId = positiveInt(url.searchParams.get("website_id"));
  if (!websiteId) throw new HttpError(400, "Website ID is required");
  await ownedWebsite(env, user.id, websiteId);
  const requested = positiveInt(url.searchParams.get("limit"));
  const limit = Math.min(requested ?? METRIC_LIMIT_DEFAULT, METRIC_LIMIT_MAX);
  const { results } = await env.DB.prepare(`
    SELECT id, website_id, uptime, response_time, checked_at
    FROM metrics
    WHERE website_id = ?
    ORDER BY checked_at DESC, id DESC
    LIMIT ?
  `).bind(websiteId, limit).all<MetricRow>();
  return json((results ?? []).map(metricJson));
}

export async function listAlerts(url: URL, env: AppEnv, user: AuthUser): Promise<Response> {
  const websiteId = optionalId(url.searchParams.get("website_id"));
  const status = optionalStatus(url.searchParams.get("status"));
  if (websiteId) await ownedWebsite(env, user.id, websiteId);
  const { results } = await env.DB.prepare(`
    SELECT a.id, a.website_id, w.name AS website_name, w.url AS website_url,
           a.alert_type, a.status, a.message, a.checked_at
    FROM alerts a
    JOIN websites w ON w.id = a.website_id
    WHERE w.user_id = ?
      AND (? IS NULL OR a.website_id = ?)
      AND (? IS NULL OR a.status = ?)
    ORDER BY a.checked_at DESC, a.id DESC
    LIMIT ?
  `).bind(user.id, websiteId, websiteId, status, status, ALERT_LIST_LIMIT).all<AlertRow>();
  return json((results ?? []).map(alertJson));
}

export async function updateAlert(request: Request, env: AppEnv, user: AuthUser, alertId: number): Promise<Response> {
  const body = await readJson(request);
  const status = textField(body.status);
  if (status !== "resolved" && status !== "unresolved") {
    throw new HttpError(400, "Status must be resolved or unresolved");
  }
  const existing = await env.DB.prepare(`
    SELECT a.id FROM alerts a
    JOIN websites w ON w.id = a.website_id
    WHERE a.id = ? AND w.user_id = ?
  `).bind(alertId, user.id).first<{ id: number }>();
  if (!existing) throw new HttpError(404, "Alert not found");
  await env.DB.prepare("UPDATE alerts SET status = ? WHERE id = ?").bind(status, alertId).run();
  const row = await env.DB.prepare(`
    SELECT a.id, a.website_id, w.name AS website_name, w.url AS website_url,
           a.alert_type, a.status, a.message, a.checked_at
    FROM alerts a
    JOIN websites w ON w.id = a.website_id
    WHERE a.id = ?
  `).bind(alertId).first<AlertRow>();
  if (!row) throw new HttpError(404, "Alert not found");
  return json({ message: "Alert updated successfully", alert: alertJson(row) });
}

async function publicUrl(raw: string): Promise<string> {
  const parsed = parseMonitorUrl(raw);
  if (parsed.kind === "invalid") throw new HttpError(400, parsed.reason);
  if (parsed.kind === "blocked") throw new HttpError(400, "URL must be a public http or https address");
  if (parsed.kind === "ip") return parsed.url;
  const dns = await resolveHost(parsed.hostname);
  if (dns === "public") return parsed.url;
  if (dns === "nxdomain") throw new HttpError(400, "URL does not resolve");
  if (dns === "unavailable") throw new HttpError(400, "Could not verify this URL. Try again.");
  throw new HttpError(400, "URL must be a public http or https address");
}

function frequencySeconds(value: unknown): number {
  if (value === undefined || value === null || value === "") return DEFAULT_FREQUENCY_SECONDS;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < MIN_FREQUENCY_SECONDS || parsed > MAX_FREQUENCY_SECONDS) {
    throw new HttpError(400, "Frequency must be a whole number of seconds from 10 to 86400");
  }
  return parsed;
}

async function ownedWebsite(env: AppEnv, userId: number, websiteId: number): Promise<void> {
  const row = await env.DB.prepare(
    "SELECT id FROM websites WHERE id = ? AND user_id = ?",
  ).bind(websiteId, userId).first<{ id: number }>();
  if (!row) throw new HttpError(404, "Website not found or unauthorized");
}

function optionalId(value: string | null): number | null {
  if (!value) return null;
  const parsed = positiveInt(value);
  if (!parsed) throw new HttpError(400, "Website ID is required");
  return parsed;
}

function optionalStatus(value: string | null): string | null {
  if (!value) return null;
  if (value !== "resolved" && value !== "unresolved") {
    throw new HttpError(400, "Status must be resolved or unresolved");
  }
  return value;
}

function metricJson(row: MetricRow) {
  return {
    id: row.id,
    website_id: row.website_id,
    uptime: row.uptime,
    response_time: row.response_time,
    timestamp: fromSqlTime(row.checked_at),
  };
}

function alertJson(row: AlertRow) {
  return {
    id: row.id,
    website_id: row.website_id,
    website_name: row.website_name,
    website_url: row.website_url,
    alert_type: row.alert_type,
    status: row.status,
    message: row.message,
    timestamp: fromSqlTime(row.checked_at),
  };
}

type MetricRow = {
  id: number;
  website_id: number;
  uptime: number;
  response_time: number;
  checked_at: string;
};

type AlertRow = {
  id: number;
  website_id: number;
  website_name: string;
  website_url: string;
  alert_type: string;
  status: string;
  message: string;
  checked_at: string;
};
