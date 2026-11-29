# Watchly frontend

React app (Create React App) deployed on Cloudflare Pages at https://watchly-8x9.pages.dev.

The API base URL is `REACT_APP_API_BASE_URL`, read when the bundle is built. A production build without that variable does not call the old Railway host. On localhost, `npm start` uses `http://127.0.0.1:8787` unless the variable is set.

```bash
npm install
npm start
```

Worker setup, local D1, and the Pages rebuild steps are in `worker/README.md`.
