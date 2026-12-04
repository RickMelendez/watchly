import os
import socket
import threading

from flask_migrate import Migrate
from sqlalchemy import inspect, text

from app import create_app, db
from app.monitor import start_monitoring

# Create the Flask app (CORS is configured inside create_app via flask-cors)
app = create_app()

# Initialize Flask-Migrate
migrate = Migrate(app, db)


def is_main_worker():
    """
    Ensures that background tasks are only started by ONE worker process
    when running multi-worker WSGI servers like Gunicorn.
    """
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.bind(("127.0.0.1", 47200))
        # Save socket reference so it's not garbage collected and stays bound.
        initialize_app._lock_socket = s
        return True
    except socket.error:
        return False


CREATE_TABLES_LOCK_KEY = 7_420_001


def create_tables():
    """Creates missing tables; never drops or alters.

    Every Gunicorn worker runs this at boot. On an empty Postgres database two workers creating the
    same table at once crash on a duplicate-key error, so they take turns behind an advisory lock
    held for one transaction (which also works through Supabase's transaction pooler).
    """
    if db.engine.dialect.name != "postgresql":
        db.create_all()
        with db.engine.begin() as conn:
            add_missing_columns(conn)
        return
    with db.engine.begin() as conn:
        conn.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": CREATE_TABLES_LOCK_KEY})
        db.metadata.create_all(conn)
        add_missing_columns(conn)


# create_all never alters a table that exists, so columns added to a model after launch are added here.
# Each entry is (table, column, SQL type and default); ADD COLUMN is the only change ever made.
ADDED_COLUMNS = [
    ("user", "plan", "VARCHAR(20) NOT NULL DEFAULT 'free'"),
    ("user", "stripe_customer_id", "VARCHAR(64)"),
    ("user", "stripe_subscription_id", "VARCHAR(64)"),
    ("log", "log_group", "VARCHAR(100) NOT NULL DEFAULT 'default'"),
]


def add_missing_columns(conn):
    inspector = inspect(conn)
    for table, column, definition in ADDED_COLUMNS:
        if column not in {c["name"] for c in inspector.get_columns(table)}:
            conn.execute(text('ALTER TABLE "%s" ADD COLUMN %s %s' % (table, column, definition)))
    conn.execute(text('CREATE UNIQUE INDEX IF NOT EXISTS ix_user_stripe_customer_id ON "user" (stripe_customer_id)'))
    conn.execute(text('CREATE INDEX IF NOT EXISTS ix_log_log_group ON log (log_group)'))


def initialize_app(run_scheduler):
    """
    Common setup code that should run once on startup.

    In production the check clock is a Cloudflare Worker cron calling /internal/run-checks
    (see app/cron.py), because free hosts sleep an idle process. The in-process scheduler is
    for local development, or for a host that never sleeps (RUN_SCHEDULER=true).
    """
    with app.app_context():
        create_tables()

    if run_scheduler and is_main_worker():
        print("Primary worker elected: Starting background monitoring scheduler...")
        monitoring_thread = threading.Thread(target=start_monitoring, args=(app,), daemon=True)
        monitoring_thread.start()


# ---------------------------------------------------------------------
# Only run the built-in Flask server if we run 'python main.py' directly.
# Gunicorn will just import 'app' and call it on its own, ignoring app.run().
# ---------------------------------------------------------------------
if __name__ == "__main__":
    initialize_app(run_scheduler=True)

    port = int(os.environ.get("PORT", 5000))
    # For local development only, run the Flask dev server.
    app.run(host="0.0.0.0", port=port, debug=True)
else:
    # Production path (Gunicorn)
    initialize_app(run_scheduler=os.getenv("RUN_SCHEDULER", "false").lower() in ("true", "1"))
    # No app.run() here. Gunicorn will serve 'app' as defined above.
