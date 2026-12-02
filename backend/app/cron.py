"""Check rounds triggered from outside the process.

Free hosts put an idle server to sleep, so the backend does not keep its own clock in production.
A Cloudflare Worker cron calls POST /internal/run-checks once a minute; each call runs two check
rounds 30 seconds apart, which keeps the advertised 30-second interval.

Gunicorn runs several worker processes (and Render can run several instances), so a lock in memory
would let two calls run at once. The run is guarded by a lease row in the database instead.
"""
import hmac
import os
import threading
import time
import uuid
from datetime import datetime, timedelta

from flask import jsonify, request
from sqlalchemy.exc import IntegrityError

from app.utils.logger import logger

ROUND_GAP_SECONDS = 30
# Longer than a normal run (two rounds 30 s apart) so a crashed process frees the job by itself.
LEASE_SECONDS = 90
LEASE_NAME = "run-checks"
METRIC_RETENTION_DAYS = int(os.getenv("METRIC_RETENTION_DAYS", "30"))
SPAN_RETENTION_DAYS = int(os.getenv("SPAN_RETENTION_DAYS", "7"))


def register_cron_routes(app):
    @app.route("/internal/run-checks", methods=["POST"])
    def run_checks():
        secret = os.getenv("CRON_SECRET", "")
        if not secret:
            return jsonify({"error": "cron disabled"}), 503
        given = request.headers.get("X-Cron-Secret", "")
        if not hmac.compare_digest(given.encode(), secret.encode()):
            return jsonify({"error": "unauthorized"}), 401
        holder = uuid.uuid4().hex
        if not acquire_lease(LEASE_NAME, holder, LEASE_SECONDS):
            return jsonify({"status": "busy", "pid": os.getpid()}), 202
        threading.Thread(target=_run_two_rounds, args=(app, holder), daemon=True).start()
        return jsonify({"status": "started", "pid": os.getpid()}), 202


def acquire_lease(name, holder, seconds):
    """Returns True for exactly one caller until the lease is released or expires.

    The UPDATE ... WHERE locked_until < now is a single atomic statement in Postgres and SQLite,
    so two processes racing for the same row cannot both see one updated row.
    """
    from app import db
    from app.models import CronLease
    now = datetime.utcnow()
    _ensure_lease_row(name, now)
    claimed = (
        CronLease.query
        .filter(CronLease.name == name, CronLease.locked_until < now)
        .update({"holder": holder, "locked_until": now + timedelta(seconds=seconds)},
                synchronize_session=False)
    )
    db.session.commit()
    return claimed == 1


def release_lease(name, holder):
    from app import db
    from app.models import CronLease
    CronLease.query.filter_by(name=name, holder=holder).update(
        {"locked_until": datetime.utcnow()}, synchronize_session=False)
    db.session.commit()


def _ensure_lease_row(name, now):
    from app import db
    from app.models import CronLease
    if db.session.get(CronLease, name):
        return
    db.session.add(CronLease(name=name, holder="", locked_until=now - timedelta(seconds=1)))
    try:
        db.session.commit()
    except IntegrityError:
        # Another process inserted the row first; that is fine.
        db.session.rollback()


def _run_two_rounds(app, holder):
    from app.monitor import run_monitoring_task
    try:
        for round_number in range(2):
            if round_number:
                time.sleep(ROUND_GAP_SECONDS)
            logger.info("Check run %s in pid %s: round %d of 2", holder[:8], os.getpid(), round_number + 1)
            run_monitoring_task(app)
        if datetime.utcnow().minute == 0:
            _delete_old_rows(app)
    except Exception as exc:
        logger.error("Check round failed: %s", type(exc).__name__)
    finally:
        with app.app_context():
            release_lease(LEASE_NAME, holder)


def _delete_old_rows(app):
    """Keeps the free 500 MB database from filling up with old samples."""
    from app import db
    from app.models import Metric, OtelSpan, Span
    with app.app_context():
        now = datetime.utcnow()
        span_cutoff = now - timedelta(days=SPAN_RETENTION_DAYS)
        metrics = Metric.query.filter(Metric.timestamp < now - timedelta(days=METRIC_RETENTION_DAYS)).delete()
        own_spans = OtelSpan.query.filter(OtelSpan.start_time < span_cutoff).delete()
        # Customer telemetry is the table that grows fastest; it shares the span retention window.
        customer_spans = Span.query.filter(Span.start_time < span_cutoff).delete()
        db.session.commit()
        logger.info("Retention: deleted %s metrics, %s own spans and %s customer spans",
                    metrics, own_spans, customer_spans)
