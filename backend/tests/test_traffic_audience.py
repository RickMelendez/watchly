"""Traffic audience: accounts when the app sends enduser.id, sessions when it only sends session.id,
unavailable when it sends neither, and a quiet window that still reads as 0 for an app that reports accounts."""
import os
import time
import uuid

import pytest

from app import create_app, db

TEN_SECONDS_NS = 10 * 1_000_000_000
THIRTY_MINUTES_NS = 30 * 60 * 1_000_000_000


@pytest.fixture
def client(tmp_path, monkeypatch):
    # The URL must be set before create_app reads it, so the suite never touches instance/watchly.db.
    monkeypatch.setenv("DATABASE_URL", "sqlite:///%s" % (tmp_path / "traffic.db"))
    app = create_app()
    with app.app_context():
        db.create_all()
    with app.test_client() as test_client:
        yield test_client


def _owner(client):
    email = "audience-%s@example.test" % uuid.uuid4().hex[:8]
    secret = uuid.uuid4().hex
    client.post("/auth/register", json={"name": "Audience", "email": email, "password": secret})
    token = client.post("/auth/login", json={"email": email, "password": secret}).get_json()["access_token"]
    return {"Authorization": "Bearer " + token}


def _project(client, auth):
    return client.post("/projects", json={"name": "App"}, headers=auth).get_json()


def _send(client, key, ages_ns, attribute=None, values=()):
    """Posts one OTLP/JSON server span per age, tagged with attribute=value when given."""
    now = time.time_ns()
    spans = []
    for index, age in enumerate(ages_ns):
        attrs = [{"key": "http.request.method", "value": {"stringValue": "GET"}},
                 {"key": "http.response.status_code", "value": {"intValue": "200"}}]
        if attribute:
            attrs.append({"key": attribute, "value": {"stringValue": values[index]}})
        spans.append({"traceId": os.urandom(16).hex(), "spanId": os.urandom(8).hex(), "name": "GET /",
                      "kind": 2, "startTimeUnixNano": str(now - age),
                      "endTimeUnixNano": str(now - age + 5_000_000), "attributes": attrs})
    body = {"resourceSpans": [{"resource": {"attributes": [
        {"key": "service.name", "value": {"stringValue": "app"}}]}, "scopeSpans": [{"spans": spans}]}]}
    response = client.post("/v1/traces", json=body, headers={"Authorization": "Bearer " + key})
    assert response.status_code == 200


def _totals(client, auth, project_id, minutes=15):
    return client.get("/projects/%d/traffic?minutes=%d" % (project_id, minutes), headers=auth).get_json()["totals"]


def test_should_report_users_unavailable_when_project_never_sent_identity(client):
    auth = _owner(client)
    project = _project(client, auth)

    totals = _totals(client, auth, project["id"])

    assert totals["users"] is None


def test_should_keep_never_received_state_for_project_without_spans(client):
    auth = _owner(client)
    project = _project(client, auth)

    traffic = client.get("/projects/%d/traffic" % project["id"], headers=auth).get_json()

    assert traffic["project"]["state"] == "never_received"


def test_should_count_distinct_accounts_not_requests(client):
    auth = _owner(client)
    project = _project(client, auth)
    _send(client, project["ingest_key"], [TEN_SECONDS_NS] * 3, "enduser.id", ["a", "a", "b"])

    totals = _totals(client, auth, project["id"])

    assert (totals["requests"], totals["users"]) == (3, 2)


def test_should_report_zero_accounts_in_quiet_window_of_reporting_app(client):
    auth = _owner(client)
    project = _project(client, auth)
    _send(client, project["ingest_key"], [THIRTY_MINUTES_NS], "enduser.id", ["a"])

    totals = _totals(client, auth, project["id"], minutes=15)

    assert (totals["requests"], totals["p95_ms"], totals["users"]) == (0, None, 0)


def test_should_count_sessions_when_app_reports_only_session_id(client):
    auth = _owner(client)
    project = _project(client, auth)
    _send(client, project["ingest_key"], [TEN_SECONDS_NS] * 3, "session.id", ["s1", "s2", "s2"])

    totals = _totals(client, auth, project["id"])

    assert (totals["identity"], totals["sessions"], totals["users"]) == ("sessions", 2, None)
