# Deploying Watchly on free tiers

| Piece | Service | Config in this repo |
|---|---|---|
| Frontend | Cloudflare Pages | `frontend/wrangler.toml` |
| Backend (Flask) | Render, free web service | `render.yaml`, `backend/Dockerfile` |
| Database | Aiven for PostgreSQL, free plan | none (tables are created on startup) |
| Check clock | Cloudflare Worker cron | `cron-worker/` |
| Alert email | Resend, free plan | `backend/app/utils/email_utils.py` |

Free hosts put an idle server to sleep, so the backend does not keep its own clock in production. The
`watchly-cron` Worker calls `POST /internal/run-checks` every minute; each call runs two check rounds
30 seconds apart. That traffic also keeps the Render instance awake, which uses about 744 of the 750
free instance hours a month, so this workspace can hold only this one free service.

## 1. Database (Aiven)

1. Create a free **Aiven for PostgreSQL** service in a US East region (Render runs in Virginia).
2. Copy the **Service URI** from the service overview. It already ends in `?sslmode=require`.
   This is your `DATABASE_URL`.

The free plan has 1 GB of storage and 20 connections. The backend opens one connection per active
request (no pool), so two Gunicorn workers stay far below the limit. Aiven powers off a free service
only after a period of inactivity, and the cron writes every minute, so it stays on.

## 2. Email (Resend)

1. Create an API key. This is your `RESEND_API_KEY`.
2. Until you verify a domain, Resend only sends from `onboarding@resend.dev` to your own Resend email.

## 3. Backend (Render)

1. **New > Blueprint**, pick this repository. Render reads `render.yaml`.
2. Fill in the values marked `sync: false`:
   - `DATABASE_URL` from step 1;
   - `CRON_SECRET`: a long random string (for example the output of `python -c "import secrets; print(secrets.token_urlsafe(32))"`);
   - `FRONTEND_URL`: your Pages URL from step 4 (you can come back and set it);
   - `RESEND_API_KEY` from step 2, and optionally `ALERT_FROM_EMAIL`;
   - `WATCHLY_OWNER_EMAIL`: the Watchly account that may see Watchly's own traces.
3. Deploy, then open `https://<service>.onrender.com/healthz`. It should answer `{"ok": true}`.

## 4. Frontend (Cloudflare Pages)

1. **Workers & Pages > Create > Pages > Connect to Git**, pick this repository.
2. Root directory `frontend`, build command `npm run build`, output directory `build`.
3. Environment variable `REACT_APP_API_BASE_URL` = your Render URL. Without it the build falls back to
   an old URL in `src/services/api.js`.

## 5. Check clock (Cloudflare Worker)

```bash
cd cron-worker
npx wrangler login
npx wrangler secret put CRON_SECRET   # paste the same value you gave Render
npx wrangler deploy
```

Set `BACKEND_URL` in `cron-worker/wrangler.toml` to your Render URL first. In the Cloudflare
dashboard, the Worker's **Logs** show one run a minute; Render's logs show
`Metrics saved successfully!` twice a minute once a website is added.

## Local development

`python main.py` starts the in-process scheduler, so no Worker is needed locally. Gunicorn starts it
only when `RUN_SCHEDULER=true`.
