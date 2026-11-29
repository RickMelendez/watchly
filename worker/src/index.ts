import type { AppEnv } from "./env.ts";
import { runChecks } from "./monitor.ts";
import { handleRequest } from "./router.ts";

export default {
  fetch(request: Request, env: AppEnv): Promise<Response> {
    return handleRequest(request, env);
  },
  async scheduled(_event: ScheduledController, env: AppEnv): Promise<void> {
    await runChecks(env);
  },
} satisfies ExportedHandler<AppEnv>;
