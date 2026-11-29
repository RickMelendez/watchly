import { json } from "./http.ts";

const MODULES = ["/containers", "/deployments", "/pipelines", "/logs", "/security"];

const SUMMARIES: Record<string, unknown> = {
  "/containers/summary": { total: 0, running: 0, stopped: 0, error: 0, avg_cpu: 0 },
  "/deployments/summary": { total: 0, success: 0, failed: 0, in_progress: 0, avg_duration_seconds: 0 },
  "/pipelines/summary": {
    total: 0, success: 0, failed: 0, running: 0, cancelled: 0, avg_duration_seconds: 0, success_rate: 0,
  },
  "/security/summary": { total: 0, open: 0, resolved: 0, critical: 0, high: 0, medium: 0, low: 0, score: 100 },
};

// These pages are still linked in the dashboard. They have no free-plan backend.
export function placeholder(method: string, path: string): Response | null {
  if (method === "POST" && path === "/billing/create-checkout-session") {
    return json({ error: "Billing is not configured" }, 503);
  }
  if (method === "GET" && path === "/api-monitoring/summary") {
    return json({
      total_endpoints: 0,
      avg_latency: 0,
      error_rate: 0,
      uptime_30d: 0,
      latency_distribution: [],
      endpoints: [],
    });
  }
  if (method === "GET" && (path === "/telemetry/routes" || path === "/telemetry/traces")) return json([]);
  if (!isModule(path)) return null;
  if (method === "GET" && path.endsWith("/summary")) return json(SUMMARIES[path] ?? {});
  if (method === "GET") return json([]);
  if (method === "DELETE" && path === "/logs/clear") return json({ message: "Cleared" });
  if (method === "DELETE") return json({ message: "Deleted" });
  if (method === "POST" || method === "PATCH") {
    return json({ error: "Not available on this deployment" }, 501);
  }
  return null;
}

function isModule(path: string): boolean {
  return MODULES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}
