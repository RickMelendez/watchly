// Workers cron cannot run faster than once a minute, so 10s and 30s
// dashboard choices are checked on this floor. Raise it only if the scheduler can.
export const MIN_CHECK_INTERVAL_SECONDS = 60;
export const DEFAULT_FREQUENCY_SECONDS = 60;
export const MIN_FREQUENCY_SECONDS = 10;
export const MAX_FREQUENCY_SECONDS = 86_400;

const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function checkIntervalSeconds(frequency: number): number {
  if (!Number.isFinite(frequency) || frequency < MIN_CHECK_INTERVAL_SECONDS) {
    return MIN_CHECK_INTERVAL_SECONDS;
  }
  return frequency;
}

export function isDue(lastCheckedSql: string | null, frequency: number, nowMs: number): boolean {
  if (!lastCheckedSql) return true;
  const lastMs = Date.parse(fromSqlTime(lastCheckedSql));
  if (Number.isNaN(lastMs)) return true;
  return nowMs - lastMs >= checkIntervalSeconds(frequency) * 1000;
}

export function transitionFor(previousUptime: number | null, uptime: number): "down" | "up" | null {
  const wasDown = previousUptime === 0;
  const isDown = uptime === 0;
  if (isDown && !wasDown) return "down";
  if (!isDown && wasDown) return "up";
  return null;
}

export function toSqlTime(date: Date): string {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

export function fromSqlTime(value: string): string {
  if (value.endsWith("Z")) return value;
  return `${value.replace(" ", "T")}Z`;
}

export function sqlDaysAgo(days: number, now: Date): string {
  return toSqlTime(new Date(now.getTime() - days * DAY_MS));
}

export function dayLabel(date: Date): string {
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}
