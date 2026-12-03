"""The Overview table draws each monitor's last 24 hours and when it was last checked."""
import uuid
from datetime import datetime, timedelta

import pytest

from app import create_app, db
from app.models import Metric, User, Website

SLOW_MS = 1200
FAST_MS = 120


@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "sqlite:///%s" % (tmp_path / "dashboard.db"))
    app = create_app()
    with app.app_context():
        db.create_all()
    return app


@pytest.fixture
def client(app):
    with app.test_client() as test_client:
        yield test_client


def _owner_with_site(client, app, checks):
    """Registers a user with one website and the given (minutes_ago, uptime, response_ms) checks."""
    email = "dash-%s@example.test" % uuid.uuid4().hex[:8]
    secret = uuid.uuid4().hex
    client.post("/auth/register", json={"name": "Dash", "email": email, "password": secret})
    token = client.post("/auth/login", json={"email": email, "password": secret}).get_json()["access_token"]
    with app.app_context():
        user = User.query.filter_by(email=email).first()
        site = Website(name="site", url="https://example.com", user_id=user.id)
        db.session.add(site)
        db.session.flush()
        now = datetime.utcnow()
        for minutes_ago, uptime, response_ms in checks:
            db.session.add(Metric(website_id=site.id, uptime=uptime, response_time=response_ms,
                                  timestamp=now - timedelta(minutes=minutes_ago)))
        db.session.commit()
    return {"Authorization": "Bearer " + token}


def _row(client, auth):
    return client.get("/dashboard/summary", headers=auth).get_json()["website_statuses"][0]


def test_should_mark_the_latest_half_hour_down_when_its_check_failed(client, app):
    auth = _owner_with_site(client, app, [(1, 0.0, 0)])

    assert _row(client, auth)["history"][-1] == "down"


def test_should_leave_half_hours_without_checks_empty(client, app):
    auth = _owner_with_site(client, app, [(1, 1.0, FAST_MS)])

    assert _row(client, auth)["history"][0] is None


def test_should_report_a_slow_latest_check_as_slow(client, app):
    auth = _owner_with_site(client, app, [(1, 1.0, SLOW_MS)])

    assert _row(client, auth)["status"] == "slow"


def test_should_average_uptime_over_the_last_24_hours(client, app):
    auth = _owner_with_site(client, app, [(90, 0.0, 0), (60, 1.0, FAST_MS), (30, 1.0, FAST_MS), (1, 1.0, FAST_MS)])

    assert _row(client, auth)["uptime_pct"] == 75.0


def test_should_send_the_last_check_time_as_utc(client, app):
    auth = _owner_with_site(client, app, [(1, 1.0, FAST_MS)])

    assert _row(client, auth)["last_check"].endswith("Z")


def test_should_show_a_monitor_without_checks_as_pending(client, app):
    auth = _owner_with_site(client, app, [])

    assert _row(client, auth)["status"] == "pending"
