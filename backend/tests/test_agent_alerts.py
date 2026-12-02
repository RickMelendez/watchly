"""Failed agent runs open one incident per agent, a later success closes it, and the Agent runs summary
counts every run in the window."""
import os
import time
import uuid

import pytest

from app import create_app, db

ONE_SECOND_NS = 1_000_000_000
STATUS_ERROR = 2


@pytest.fixture
def sent_emails(monkeypatch):
    # Resend is the system boundary: record what would be sent instead of calling it.
    sent = []
    monkeypatch.setattr("app.agent_alerts._send_in_background", lambda *email: sent.append(email))
    return sent


@pytest.fixture
def client(tmp_path, monkeypatch, sent_emails):
    monkeypatch.setenv("DATABASE_URL", "sqlite:///%s" % (tmp_path / "agents.db"))
    app = create_app()
    with app.app_context():
        db.create_all()
    with app.test_client() as test_client:
        yield test_client


def _owner(client):
    email = "agents-%s@example.test" % uuid.uuid4().hex[:8]
    secret = uuid.uuid4().hex
    client.post("/auth/register", json={"name": "Agents", "email": email, "password": secret})
    token = client.post("/auth/login", json={"email": email, "password": secret}).get_json()["access_token"]
    return {"Authorization": "Bearer " + token}


def _project(client, auth):
    return client.post("/projects", json={"name": "Nexora"}, headers=auth).get_json()


def _run(failed=False, age_s=0, agent="AGENT-007", model="qwen3.5:4b"):
    """Spans of one agent run: the invoke_agent root and one model call with tokens."""
    end = time.time_ns() - age_s * ONE_SECOND_NS
    start = end - 2 * ONE_SECOND_NS
    trace_id, root_id = os.urandom(16).hex(), os.urandom(8).hex()
    root = {"traceId": trace_id, "spanId": root_id, "name": "invoke_agent " + agent, "kind": 1,
            "startTimeUnixNano": str(start), "endTimeUnixNano": str(end),
            "attributes": [{"key": "gen_ai.operation.name", "value": {"stringValue": "invoke_agent"}},
                           {"key": "gen_ai.agent.id", "value": {"stringValue": agent}}]}
    if failed:
        root["status"] = {"code": STATUS_ERROR}
        root["attributes"].append({"key": "error.type", "value": {"stringValue": "tool_error"}})
    call = {"traceId": trace_id, "spanId": os.urandom(8).hex(), "parentSpanId": root_id, "name": "chat " + model,
            "kind": 3, "startTimeUnixNano": str(start), "endTimeUnixNano": str(end - ONE_SECOND_NS),
            "attributes": [{"key": "gen_ai.operation.name", "value": {"stringValue": "chat"}},
                           {"key": "gen_ai.request.model", "value": {"stringValue": model}},
                           {"key": "gen_ai.usage.input_tokens", "value": {"intValue": "100"}},
                           {"key": "gen_ai.usage.output_tokens", "value": {"intValue": "10"}}]}
    return [root, call]


def _send(client, key, spans):
    body = {"resourceSpans": [{"resource": {"attributes": [
        {"key": "service.name", "value": {"stringValue": "nexora"}}]}, "scopeSpans": [{"spans": spans}]}]}
    response = client.post("/v1/traces", json=body, headers={"Authorization": "Bearer " + key})
    assert response.status_code == 200


def _summary(client, auth, project_id):
    return client.get("/projects/%d/runs/summary?minutes=60" % project_id, headers=auth).get_json()


def test_should_open_incident_when_agent_run_fails(client):
    auth = _owner(client)
    project = _project(client, auth)

    _send(client, project["ingest_key"], _run(failed=True))

    assert [i["agent"] for i in _summary(client, auth, project["id"])["incidents"]] == ["AGENT-007"]


def test_should_email_owner_once_while_agent_keeps_failing(client, sent_emails):
    auth = _owner(client)
    project = _project(client, auth)

    _send(client, project["ingest_key"], _run(failed=True, age_s=60) + _run(failed=True, age_s=30))
    _send(client, project["ingest_key"], _run(failed=True))

    assert len(sent_emails) == 1


def test_should_count_each_failed_run_in_the_open_incident(client):
    auth = _owner(client)
    project = _project(client, auth)

    _send(client, project["ingest_key"], _run(failed=True, age_s=60) + _run(failed=True, age_s=30))

    assert _summary(client, auth, project["id"])["incidents"][0]["failures"] == 2


def test_should_not_count_a_resent_failed_run_twice(client):
    auth = _owner(client)
    project = _project(client, auth)
    failed_run = _run(failed=True)

    _send(client, project["ingest_key"], failed_run)
    _send(client, project["ingest_key"], failed_run)

    assert _summary(client, auth, project["id"])["incidents"][0]["failures"] == 1


def test_should_resolve_incident_when_a_later_run_succeeds(client):
    auth = _owner(client)
    project = _project(client, auth)

    _send(client, project["ingest_key"], _run(failed=True, age_s=30))
    _send(client, project["ingest_key"], _run())

    assert _summary(client, auth, project["id"])["incidents"] == []


def test_should_send_recovery_email_when_incident_resolves(client, sent_emails):
    auth = _owner(client)
    project = _project(client, auth)

    _send(client, project["ingest_key"], _run(failed=True, age_s=30))
    _send(client, project["ingest_key"], _run())

    assert "running again" in sent_emails[-1][1]


def test_should_keep_incident_open_when_success_started_before_the_failure(client):
    auth = _owner(client)
    project = _project(client, auth)

    _send(client, project["ingest_key"], _run(failed=True))
    _send(client, project["ingest_key"], _run(age_s=120))

    assert len(_summary(client, auth, project["id"])["incidents"]) == 1


def test_should_keep_incidents_separate_per_agent(client):
    auth = _owner(client)
    project = _project(client, auth)

    _send(client, project["ingest_key"], _run(failed=True, agent="AGENT-007") + _run(failed=True, agent="AGENT-002"))

    assert len(_summary(client, auth, project["id"])["incidents"]) == 2


def test_should_resolve_incident_by_hand(client):
    auth = _owner(client)
    project = _project(client, auth)
    _send(client, project["ingest_key"], _run(failed=True))
    incident = _summary(client, auth, project["id"])["incidents"][0]

    client.post("/projects/%d/incidents/%d/resolve" % (project["id"], incident["id"]), headers=auth)

    assert _summary(client, auth, project["id"])["incidents"] == []


def test_should_hide_incidents_of_another_users_project(client):
    owner, stranger = _owner(client), _owner(client)
    project = _project(client, owner)
    _send(client, project["ingest_key"], _run(failed=True))
    incident = _summary(client, owner, project["id"])["incidents"][0]

    response = client.post("/projects/%d/incidents/%d/resolve" % (project["id"], incident["id"]), headers=stranger)

    assert response.status_code == 404


def test_should_show_open_agent_incidents_on_the_overview(client):
    auth = _owner(client)
    project = _project(client, auth)
    _send(client, project["ingest_key"], _run(failed=True))

    summary = client.get("/dashboard/summary", headers=auth).get_json()

    assert [(i["agent"], i["project_name"]) for i in summary["agent_incidents"]] == [("AGENT-007", "Nexora")]


def test_should_report_failure_rate_across_runs(client):
    auth = _owner(client)
    project = _project(client, auth)

    _send(client, project["ingest_key"], _run(failed=True, age_s=60) + _run(age_s=30) + _run(age_s=20) + _run())

    assert _summary(client, auth, project["id"])["totals"]["failure_rate"] == 25.0


def test_should_sum_tokens_per_model(client):
    auth = _owner(client)
    project = _project(client, auth)

    _send(client, project["ingest_key"], _run(age_s=30) + _run())

    assert _summary(client, auth, project["id"])["models"] == [
        {"model": "qwen3.5:4b", "calls": 2, "failed": 0, "input_tokens": 200, "output_tokens": 20}]


def test_should_report_no_runs_as_unknown_failure_rate(client):
    auth = _owner(client)
    project = _project(client, auth)

    assert _summary(client, auth, project["id"])["totals"]["failure_rate"] is None
