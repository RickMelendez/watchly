import type { AuthUser } from "./auth.ts";
import type { AppEnv } from "./env.ts";
import { json, roundTo } from "./http.ts";
import { dayLabel, fromSqlTime, sqlDaysAgo, toSqlTime } from "./schedule.ts";

const TREND_DAYS = 30;
const TREND_HOURS = 24;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export async function dashboardSummary(env: AppEnv, user: AuthUser, now = new Date()): Promise<Response> {
  const since = toSqlTime(new Date(now.getTime() - TREND_HOURS * HOUR_MS));
  const [counts, latest, trend, alerts, statuses] = await env.DB.batch([
    env.DB.prepare(`
      SELECT
        (SELECT COUNT(*) FROM websites WHERE user_id = ?) AS websites_count,
        (
          SELECT COUNT(*) FROM alerts a
          JOIN websites w ON w.id = a.website_id
          WHERE w.user_id = ? AND a.status = 'unresolved'
        ) AS active_alerts
    `).bind(user.id, user.id),
    env.DB.prepare(`
      SELECT AVG(m.response_time) AS avg_response_time, AVG(m.uptime) AS uptime
      FROM websites w
      JOIN metrics m ON m.id = (
        SELECT id FROM metrics WHERE website_id = w.id
        ORDER BY checked_at DESC, id DESC LIMIT 1
      )
      WHERE w.user_id = ?
    `).bind(user.id),
    env.DB.prepare(`
      SELECT substr(m.checked_at, 12, 2) || ':00' AS time,
             AVG(m.response_time) AS response_time,
             MIN(m.checked_at) AS sort_key
      FROM metrics m
      JOIN websites w ON w.id = m.website_id
      WHERE w.user_id = ? AND m.checked_at >= ?
      GROUP BY time
      ORDER BY sort_key
    `).bind(user.id, since),
    env.DB.prepare(`
      SELECT a.id, w.name AS website_name, a.alert_type, a.status, a.checked_at
      FROM alerts a
      JOIN websites w ON w.id = a.website_id
      WHERE w.user_id = ? AND a.status = 'unresolved'
      ORDER BY a.checked_at DESC, a.id DESC
      LIMIT 5
    `).bind(user.id),
    env.DB.prepare(`
      SELECT w.id, w.name, w.url,
             CASE WHEN m.uptime >= 0.5 THEN 'up' ELSE 'down' END AS status,
             COALESCE(m.response_time, 0) AS response_time,
             COALESCE(m.uptime, 0) AS uptime
      FROM websites w
      LEFT JOIN metrics m ON m.id = (
        SELECT id FROM metrics WHERE website_id = w.id
        ORDER BY checked_at DESC, id DESC LIMIT 1
      )
      WHERE w.user_id = ?
      ORDER BY w.id
    `).bind(user.id),
  ]);

  const countRow = first<{ websites_count: number; active_alerts: number }>(counts);
  const latestRow = first<{ avg_response_time: number | null; uptime: number | null }>(latest);
  return json({
    websites_count: countRow?.websites_count ?? 0,
    avg_response_time: roundTo(latestRow?.avg_response_time ?? 0, 1),
    active_alerts: countRow?.active_alerts ?? 0,
    uptime_percentage: roundTo((latestRow?.uptime ?? 0) * 100, 2),
    response_trend: rows<{ time: string; response_time: number }>(trend).map((row) => ({
      time: row.time,
      response_time: roundTo(row.response_time, 1),
    })),
    recent_alerts: rows<RecentAlert>(alerts).map((row) => ({
      id: row.id,
      website_name: row.website_name,
      alert_type: row.alert_type,
      status: row.status,
      timestamp: fromSqlTime(row.checked_at),
    })),
    website_statuses: rows<StatusRow>(statuses).map((row) => ({
      id: row.id,
      name: row.name,
      url: row.url,
      status: row.status,
      response_time: roundTo(row.response_time, 1),
      uptime_pct: roundTo(row.uptime * 100, 2),
    })),
  });
}

export async function analyticsSummary(env: AppEnv, user: AuthUser, now = new Date()): Promise<Response> {
  const since = sqlDaysAgo(TREND_DAYS, now);
  const [totals, alerts, daily, sites] = await env.DB.batch([
    env.DB.prepare(`
      SELECT COUNT(*) AS total_checks,
             AVG(CASE WHEN m.checked_at >= ? THEN m.response_time END) AS avg_response_time,
             AVG(CASE WHEN m.checked_at >= ? THEN m.uptime END) AS uptime
      FROM metrics m
      JOIN websites w ON w.id = m.website_id
      WHERE w.user_id = ?
    `).bind(since, since, user.id),
    env.DB.prepare(`
      SELECT COUNT(*) AS total_alerts
      FROM alerts a
      JOIN websites w ON w.id = a.website_id
      WHERE w.user_id = ?
    `).bind(user.id),
    env.DB.prepare(`
      SELECT substr(m.checked_at, 1, 10) AS day, AVG(m.response_time) AS response_time
      FROM metrics m
      JOIN websites w ON w.id = m.website_id
      WHERE w.user_id = ? AND m.checked_at >= ?
      GROUP BY day
    `).bind(user.id, since),
    env.DB.prepare(`
      SELECT w.id, w.name, w.url,
             AVG(m.response_time) AS avg_response_time,
             AVG(m.uptime) AS uptime,
             COUNT(m.id) AS checks,
             (
               SELECT COUNT(*) FROM alerts a
               WHERE a.website_id = w.id AND a.checked_at >= ?
             ) AS alerts_30d
      FROM websites w
      LEFT JOIN metrics m ON m.website_id = w.id AND m.checked_at >= ?
      WHERE w.user_id = ?
      GROUP BY w.id
      ORDER BY AVG(m.uptime) DESC, w.id
    `).bind(since, since, user.id),
  ]);

  const totalRow = first<{ total_checks: number; avg_response_time: number | null; uptime: number | null }>(totals);
  const alertRow = first<{ total_alerts: number }>(alerts);
  const byDay = new Map(rows<{ day: string; response_time: number }>(daily).map((row) => [row.day, row.response_time]));
  return json({
    total_checks: totalRow?.total_checks ?? 0,
    avg_response_time: roundTo(totalRow?.avg_response_time ?? 0, 1),
    uptime_percentage: roundTo((totalRow?.uptime ?? 0) * 100, 2),
    total_alerts: alertRow?.total_alerts ?? 0,
    response_trend: trendDays(byDay, now),
    website_performance: rows<SitePerformance>(sites).map((row) => ({
      id: row.id,
      name: row.name,
      url: row.url,
      avg_response_time: roundTo(row.avg_response_time ?? 0, 1),
      uptime_percentage: roundTo((row.uptime ?? 0) * 100, 2),
      checks: row.checks,
      alerts_30d: row.alerts_30d,
    })),
  });
}

function trendDays(byDay: Map<string, number>, now: Date): { day: string; response_time: number | null }[] {
  const trend = [];
  for (let age = TREND_DAYS - 1; age >= 0; age -= 1) {
    const date = new Date(now.getTime() - age * DAY_MS);
    const key = date.toISOString().slice(0, 10);
    const value = byDay.get(key);
    trend.push({ day: dayLabel(date), response_time: value === undefined ? null : roundTo(value, 1) });
  }
  return trend;
}

function rows<T>(result: D1Result): T[] {
  return (result.results ?? []) as T[];
}

function first<T>(result: D1Result): T | null {
  const row = result.results?.[0];
  return row ? row as T : null;
}

type RecentAlert = {
  id: number;
  website_name: string;
  alert_type: string;
  status: string;
  checked_at: string;
};

type StatusRow = {
  id: number;
  name: string;
  url: string;
  status: string;
  response_time: number;
  uptime: number;
};

type SitePerformance = {
  id: number;
  name: string;
  url: string;
  avg_response_time: number | null;
  uptime: number | null;
  checks: number;
  alerts_30d: number;
};
