"""POST /v1/logs: services send log lines with their project key, and they show up under their log group."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app import create_app, db


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "sqlite:///%s" % (tmp_path / "logs.db"))
    app = create_app()
    with app.app_context():
        db.create_all()
    with app.test_client() as test_client:
        yield test_client


@pytest.fixture
def auth(client):
    email = "logs-%s@example.test" % uuid.uuid4().hex[:8]
    secret = uuid.uuid4().hex
    client.post("/auth/register", json={"name": "Logs", "email": email, "password": secret})
    token = client.post("/auth/login", json={"email": email, "password": secret}).get_json()["access_token"]
    return {"Authorization": "Bearer " + token}


@pytest.fixture
def key(client, auth):
    return client.post("/projects", json={"name": "HBnB"}, headers=auth).get_json()["ingest_key"]


def _now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def _line(**overrides):
    line = {"timestamp": _now(), "level": "WARN", "service": "hbnb-api", "log_group": "/hbnb/auth",
            "message": 'auth.login.failed: login failed request_id="4bf92f3577b34da6a3ce929d0e0e4736"'}
    line.update(overrides)
    return line


def _send(client, key, lines):
    return client.post("/v1/logs", json={"logs": lines}, headers={"Authorization": "Bearer " + key})


def test_should_reject_a_request_without_a_project_key(client):
    assert client.post("/v1/logs", json={"logs": [_line()]}).status_code == 401


def test_should_accept_valid_lines(client, key):
    assert _send(client, key, [_line(), _line()]).get_json() == {"accepted": 2, "rejected": 0}


def test_should_show_sent_lines_under_their_log_group(client, auth, key):
    _send(client, key, [_line(), _line(log_group="/hbnb/places")])
    shown = client.get("/logs/?log_group=/hbnb/auth", headers=auth).get_json()
    assert [entry["log_group"] for entry in shown] == ["/hbnb/auth"]


def test_should_find_every_line_of_a_request_by_its_id(client, auth, key):
    _send(client, key, [_line(), _line(log_group="/hbnb/places"), _line(message="other request")])
    shown = client.get("/logs/?search=4bf92f3577b34da6a3ce929d0e0e4736", headers=auth).get_json()
    assert len(shown) == 2


def test_should_reject_a_line_with_an_unknown_level(client, key):
    assert _send(client, key, [_line(level="LOUD")]).get_json() == {"accepted": 0, "rejected": 1}


def test_should_reject_a_line_without_a_log_group(client, key):
    assert _send(client, key, [_line(log_group="")]).get_json() == {"accepted": 0, "rejected": 1}


def test_should_reject_a_line_older_than_the_window(client, key):
    old = (datetime.now(timezone.utc) - timedelta(days=8)).strftime("%Y-%m-%dT%H:%M:%SZ")
    assert _send(client, key, [_line(timestamp=old)]).get_json() == {"accepted": 0, "rejected": 1}


def test_should_reject_lines_past_the_per_request_limit(client, key):
    assert _send(client, key, [_line()] * 501).get_json() == {"accepted": 500, "rejected": 1}


def test_should_reject_a_body_without_a_logs_list(client, key):
    response = client.post("/v1/logs", json={"logs": "nope"}, headers={"Authorization": "Bearer " + key})
    assert response.status_code == 400
