// Secrets are not wrangler bindings, so they are not in the generated Env.
export type AppEnv = Env & {
  JWT_SECRET?: string;
  EMAIL_API_URL?: string;
  EMAIL_API_KEY?: string;
};
