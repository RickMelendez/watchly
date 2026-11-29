import type { AppEnv } from "./env.ts";

const EMAIL_TIMEOUT_MS = 5_000;

export function emailConfigured(env: AppEnv): boolean {
  return Boolean(env.EMAIL_API_URL?.trim() && env.EMAIL_API_KEY?.trim());
}

export async function sendAlertEmail(env: AppEnv, to: string, subject: string, text: string): Promise<void> {
  const url = env.EMAIL_API_URL?.trim() ?? "";
  const key = env.EMAIL_API_KEY?.trim() ?? "";
  if (!url || !key) return;
  let endpoint: URL;
  try {
    endpoint = new URL(url);
  } catch {
    console.error(JSON.stringify({ message: "EMAIL_API_URL is not a valid URL" }));
    return;
  }
  if (endpoint.protocol !== "https:") {
    console.error(JSON.stringify({ message: "EMAIL_API_URL must use https" }));
    return;
  }
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({ to, subject, text }),
    signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
  });
  await response.body?.cancel();
  if (!response.ok) {
    console.error(JSON.stringify({ message: "alert email rejected", status: response.status }));
  }
}
