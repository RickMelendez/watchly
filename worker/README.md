# Watchly worker

Cloudflare Worker that replaces the old Flask API. It uses D1 for storage and a cron trigger for uptime checks. The React app keeps the same routes it already calls.

Nothing here creates a Cloudflare resource. The `database_id` in `wrangler.toml` is a placeholder until you create the database.

## Local development

Requirements: Node 22 and a checkout of this repo.

```bash
cd worker
npm install
cp .dev.vars.example .dev.vars
```

Put a random secret of at least 32 characters in `.dev.vars`:

```bash
openssl rand -base64 32
```

`.dev.vars` is gitignored. Do not commit it.

```bash
npx wrangler d1 migrations apply watchly --local
npx wrangler dev --test-scheduled
```

Confirm the migration prompt. `wrangler dev` serves `http://127.0.0.1:8787` and uses a local D1 database under `.wrangler/`. That folder is gitignored. `--test-scheduled` exposes `GET /__scheduled`, which runs the cron handler once.

In another terminal:

```bash
cd frontend
npm install
npm start
```

The dev server is `http://localhost:3000`. Register, add a public `https://` URL, and wait for the next minute. To run the checker immediately:

```bash
curl -s "http://127.0.0.1:8787/__scheduled"
```

Then reload the dashboard. `GET /metrics?website_id=<id>` returns the check.

Optional email: set both `EMAIL_API_URL` (https) and `EMAIL_API_KEY` in `.dev.vars`. On a down/up transition the worker POSTs `{ "to", "subject", "text" }` with `Authorization: Bearer <key>`. If either value is missing, the alert is stored and no email is sent.

## Deploy (Ricky)

Do this from `worker/` after `npm install`. This spends nothing if the account stays on the Workers Free and D1 Free plans. Do not enable Containers, Queues, or other paid products.

1. `npx wrangler login`
2. `npx wrangler d1 create watchly`
3. Copy the printed `database_id` into `worker/wrangler.toml`, replacing `00000000-0000-0000-0000-000000000000`.
4. `npx wrangler d1 migrations apply watchly --remote`
5. `npx wrangler secret put JWT_SECRET` and paste a new 32+ character secret. There is no default.
6. Optional: `npx wrangler secret put EMAIL_API_URL` and `npx wrangler secret put EMAIL_API_KEY`.
7. `npx wrangler deploy`
8. Copy the `*.workers.dev` URL from the deploy output.

Pages rebuild, from the project that serves https://watchly-8x9.pages.dev:

1. Settings, Environment variables, Production (and Preview if you use it).
2. Set `REACT_APP_API_BASE_URL` to the Worker URL from step 8. No trailing slash.
3. Retry the deployment so Create React App inlines the variable. A rebuild is required. Changing the variable alone does not update an existing bundle.

Or build locally and deploy the `frontend/build` folder with the same variable set in the shell:

```bash
cd frontend
REACT_APP_API_BASE_URL=https://watchly.<account>.workers.dev npm run build
npx wrangler pages deploy build --project-name watchly-frontend
```

Use the real Pages project name if it is not `watchly-frontend`. CORS allows `https://watchly-8x9.pages.dev`, `http://localhost`, and `http://127.0.0.1` on any port.

## What the worker implements

- `POST /auth/register`, `POST /auth/login` (JWT, Web Crypto HS256, 7 day expiry)
- `GET /websites`, `POST /websites/add`, `DELETE /websites/delete/:id`
- `GET /metrics?website_id=&limit=`
- `GET /alerts`, `PATCH /alerts/:id`
- `GET /dashboard/summary`, `GET /analytics/summary`
- Cron every minute. A site is checked only when it is due. The dashboard stores frequency in seconds. Values under 60 seconds are checked once a minute, because Workers cron cannot run faster.

Checks use at most 8 sites per run, 6 concurrent connections, and 40 subrequests, under the Free plan caps (10ms CPU, 50 subrequests, 6 connections). Metrics older than 30 days and alerts older than 90 days are deleted in small batches so writes stay under the D1 free daily write cap.

User URLs must be `http` or `https`. Localhost, private, link-local, CGNAT, and metadata names and addresses are rejected, including hostnames that resolve to those addresses.

## Placeholder responses

These dashboard pages are still linked, and the worker answers them so the UI does not error. Writes return 501. Lists are empty.

- Containers, deployments, pipelines, logs, security
- `GET /api-monitoring/summary`, `GET /telemetry/routes`, `GET /telemetry/traces`
- `POST /billing/create-checkout-session` returns 503, billing is not configured

## Tests

```bash
cd worker
npm test
npm run typecheck
```
