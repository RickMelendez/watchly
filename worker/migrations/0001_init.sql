CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL
);

-- frequency is seconds, which is what the dashboard select sends.
-- last_checked_at is UTC "YYYY-MM-DD HH:MM:SS" and is the due-check clock.
CREATE TABLE websites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  name TEXT NOT NULL,
  frequency INTEGER NOT NULL DEFAULT 60,
  last_checked_at TEXT
);

CREATE INDEX idx_websites_user ON websites(user_id);
CREATE INDEX idx_websites_due ON websites(last_checked_at);

CREATE TABLE metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  website_id INTEGER NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  response_time REAL NOT NULL,
  uptime REAL NOT NULL,
  checked_at TEXT NOT NULL
);

CREATE INDEX idx_metrics_site_time ON metrics(website_id, checked_at, id);
CREATE INDEX idx_metrics_checked ON metrics(checked_at);

CREATE TABLE alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  website_id INTEGER NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  alert_type TEXT NOT NULL,
  status TEXT NOT NULL,
  message TEXT NOT NULL,
  checked_at TEXT NOT NULL
);

CREATE INDEX idx_alerts_site_status ON alerts(website_id, status, checked_at);
CREATE INDEX idx_alerts_checked ON alerts(checked_at);
