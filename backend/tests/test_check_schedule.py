"""Each monitor is checked on its own interval, not on every round."""
import uuid
from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest

from app import create_app, db
from app.models import Metric, Website
from app.schedule import DEFAULT_FREQUENCY_SECONDS, select_due


NOW = datetime(2026, 12, 4, 12, 0, 0)


def _site(site_id, frequency):
    return SimpleNamespace(id=site_id, frequency=frequency)


def test_should_check_a_monitor_that_was_never_checked():
    assert select_due([_site(1, 60)], {}, NOW) == [_site(1, 60)]


def test_should_skip_a_one_minute_monitor_checked_30_seconds_ago():
    last = {1: NOW - timedelta(seconds=30)}
    assert select_due([_site(1, 60)], last, NOW) == []


def test_should_check_a_one_minute_monitor_checked_a_round_late():
    # Rounds drift by a second or two; 58 s must still count as a full minute.
    last = {1: NOW - timedelta(seconds=58)}
    assert select_due([_site(1, 60)], last, NOW) == [_site(1, 60)]


def test_should_treat_intervals_below_30_seconds_as_30_seconds():
    last = {1: NOW - timedelta(seconds=15)}
    assert select_due([_site(1, 10)], last, NOW) == []


@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "sqlite:///%s" % (tmp_path / "schedule.db"))
    monkeypatch.setenv("WATCHLY_OWNER_EMAIL", "")
    app = create_app()
    with app.app_context():
        db.create_all()
    return app


@pytest.fixture
def headers(app):
    login = {"email": "sch-%s@example.test" % uuid.uuid4().hex[:8], "password": uuid.uuid4().hex}
    with app.test_client() as client:
        client.post("/auth/register", json={"name": "Sch", **login})
        access = client.post("/auth/login", json=login).get_json()["access_token"]
    return {"Authorization": "Bearer " + access}


def _post_monitor(app, headers, **extra):
    with app.test_client() as client:
        return client.post("/websites/", headers=headers,
                           json={"url": "https://example.com", "name": "ex", **extra})


def test_should_reject_a_10_second_interval(app, headers):
    assert _post_monitor(app, headers, frequency=10).status_code == 400


def test_should_save_the_interval_in_seconds(app, headers):
    assert _post_monitor(app, headers, frequency=300).get_json()["frequency"] == 300


def test_should_default_to_one_minute_when_no_interval_is_given(app, headers):
    assert _post_monitor(app, headers).get_json()["frequency"] == DEFAULT_FREQUENCY_SECONDS


def test_should_only_check_due_monitors_in_a_round(app, headers, monkeypatch):
    import app.monitor as monitor

    fresh_id = _post_monitor(app, headers, frequency=3600).get_json()["id"]
    stale_id = _post_monitor(app, headers, frequency=60).get_json()["id"]
    with app.app_context():
        recent = datetime.utcnow() - timedelta(seconds=10)
        db.session.add_all([
            Metric(website_id=fresh_id, response_time=100, uptime=1, timestamp=recent),
            Metric(website_id=stale_id, response_time=100, uptime=1, timestamp=recent - timedelta(minutes=5)),
        ])
        db.session.commit()

    checked = []

    async def fake_check(website):
        checked.append(website.id)
        return {"website_id": website.id, "response_time": 50, "uptime": 1, "timestamp": datetime.utcnow()}

    async def no_alert(*args):
        return None

    monkeypatch.setattr(monitor, "check_websites", fake_check)
    monkeypatch.setattr(monitor, "check_for_alert", no_alert)
    monitor.run_monitoring_task(app)

    assert checked == [stale_id]
