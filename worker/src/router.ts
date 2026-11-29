import { login, register, requireUser } from "./accounts.ts";
import type { AppEnv } from "./env.ts";
import { HttpError, json, positiveInt, preflight, withCors } from "./http.ts";
import { placeholder } from "./placeholders.ts";
import { addWebsite, deleteWebsite, listAlerts, listMetrics, listWebsites, updateAlert } from "./sites.ts";
import { analyticsSummary, dashboardSummary } from "./summaries.ts";

export async function handleRequest(request: Request, env: AppEnv): Promise<Response> {
  const origin = request.headers.get("Origin");
  if (request.method === "OPTIONS") return preflight(origin);
  try {
    return withCors(await route(request, env), origin);
  } catch (error) {
    if (!(error instanceof HttpError)) {
      console.error(JSON.stringify({
        message: error instanceof Error ? error.message : "unknown error",
      }));
    }
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof HttpError ? error.message : "Internal error";
    return withCors(json({ error: message }, status), origin);
  }
}

async function route(request: Request, env: AppEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = normalize(url.pathname);
  const method = request.method;
  if (method === "GET" && path === "/") return json({ service: "watchly", ok: true });
  if (method === "POST" && path === "/auth/register") return register(request, env);
  if (method === "POST" && path === "/auth/login") return login(request, env);

  const user = await requireUser(request, env);
  if (method === "GET" && path === "/websites") return listWebsites(env, user);
  if (method === "POST" && path === "/websites/add") return addWebsite(request, env, user);
  if (method === "DELETE" && path.startsWith("/websites/delete/")) {
    return deleteWebsite(env, user, pathId(path, "/websites/delete/"));
  }
  if (method === "GET" && path === "/metrics") return listMetrics(url, env, user);
  if (method === "GET" && path === "/alerts") return listAlerts(url, env, user);
  if (method === "PATCH" && path.startsWith("/alerts/")) {
    return updateAlert(request, env, user, pathId(path, "/alerts/"));
  }
  if (method === "GET" && path === "/dashboard/summary") return dashboardSummary(env, user);
  if (method === "GET" && path === "/analytics/summary") return analyticsSummary(env, user);
  return placeholder(method, path) ?? json({ error: "Not found" }, 404);
}

function normalize(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) return pathname.slice(0, -1);
  return pathname;
}

function pathId(path: string, prefix: string): number {
  const id = positiveInt(path.slice(prefix.length));
  if (!id || path.slice(prefix.length).includes("/")) throw new HttpError(404, "Not found");
  return id;
}
