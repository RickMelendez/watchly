// Watchly's clock. Runs every minute and asks the backend to start its check rounds.
// The backend answers 202 right away and runs the checks in the background.

const REQUEST_TIMEOUT_MS = 70_000; // a sleeping Render instance can take up to a minute to wake

export default {
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(triggerChecks(env));
  },
};

async function triggerChecks(env) {
  const response = await fetch(`${env.BACKEND_URL}/internal/run-checks`, {
    method: "POST",
    headers: { "X-Cron-Secret": env.CRON_SECRET },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status !== 202) {
    console.error(`run-checks answered ${response.status}`);
  }
}
