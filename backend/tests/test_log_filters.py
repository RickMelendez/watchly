"""GET /logs/ filters by log group and time range; POST /logs/ files a line under a group."""
import uuid
from datetime import datetime, timedelta

import pytest

from app import create_app, db
from app.models import Log


@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "sqlite:///%s" % (tmp_path / "logs.db"))
    monkeypatch.setenv("WATCHLY_OWNER_EMAIL", "")
    app = create_app()
    with app.app_context():
        db.create_all()
    return app


@pytest.fixture
def client(app):
    with app.test_client() as test_client:
        yield test_client


@pytest.fixture
def headers(client):
    login = {"email": "log-%s@example.test" % uuid.uuid4().hex[:8], "password": uuid.uuid4().hex}
    client.post("/auth/register", json={"name": "Log", **login})
    access = client.post("/auth/login", json=login).get_json()["access_token"]
    return {"Authorization": "Bearer " + access}


def _post(client, headers, **body):
    return client.post("/logs/", headers=headers, json={"message": "hello", **body})


def _age(app, log_id, minutes):
    with app.app_context():
        db.session.get(Log, log_id).timestamp = datetime.utcnow() - timedelta(minutes=minutes)
        db.session.commit()


def _messages(response):
    return [line["message"] for line in response.get_json()]


def test_should_file_a_line_under_the_given_log_group(client, headers):
    assert _post(client, headers, log_group="/hbnb/api").get_json()["log_group"] == "/hbnb/api"


def test_should_file_a_line_under_default_when_no_group_is_given(client, headers):
    assert _post(client, headers).get_json()["log_group"] == "default"


def test_should_reject_a_group_longer_than_100_characters(client, headers):
    assert _post(client, headers, log_group="g" * 101).status_code == 400


def test_should_reject_an_unknown_level(client, headers):
    assert _post(client, headers, level="LOUD").status_code == 400


def test_should_return_only_the_requested_group(client, headers):
    _post(client, headers, message="api line", log_group="api")
    _post(client, headers, message="web line", log_group="web")
    assert _messages(client.get("/logs/?log_group=api", headers=headers)) == ["api line"]


def test_should_return_only_lines_after_since(app, client, headers):
    old = _post(client, headers, message="old").get_json()["id"]
    _age(app, old, 60)
    _post(client, headers, message="new")
    since = (datetime.utcnow() - timedelta(minutes=5)).isoformat() + "Z"
    assert _messages(client.get("/logs/", headers=headers, query_string={"since": since})) == ["new"]


def test_should_return_only_lines_before_until(app, client, headers):
    old = _post(client, headers, message="old").get_json()["id"]
    _age(app, old, 60)
    _post(client, headers, message="new")
    until = (datetime.utcnow() - timedelta(minutes=5)).isoformat() + "Z"
    assert _messages(client.get("/logs/", headers=headers, query_string={"until": until})) == ["old"]


def test_should_reject_a_since_that_is_not_a_date(client, headers):
    assert client.get("/logs/?since=yesterday", headers=headers).status_code == 400


def test_should_list_each_group_with_its_line_count(client, headers):
    _post(client, headers, log_group="api")
    _post(client, headers, log_group="api")
    _post(client, headers, log_group="web")
    groups = client.get("/logs/groups", headers=headers).get_json()
    assert groups == [{"log_group": "api", "count": 2}, {"log_group": "web", "count": 1}]


def test_should_send_timestamps_marked_as_utc(client, headers):
    assert _post(client, headers).get_json()["timestamp"].endswith("Z")
