"""DELETE /websites/ removes every monitor of the signed-in account and nothing of anyone else's."""
import uuid

import pytest

from app import create_app, db
from app.models import Alert, Metric, Website


@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "sqlite:///%s" % (tmp_path / "delete_all.db"))
    monkeypatch.setenv("WATCHLY_OWNER_EMAIL", "")
    app = create_app()
    with app.app_context():
        db.create_all()
    return app


@pytest.fixture
def client(app):
    with app.test_client() as test_client:
        yield test_client


def _signup(client):
    login = {"email": "del-%s@example.test" % uuid.uuid4().hex[:8], "password": uuid.uuid4().hex}
    client.post("/auth/register", json={"name": "Del", **login})
    access = client.post("/auth/login", json=login).get_json()["access_token"]
    return {"Authorization": "Bearer " + access}


def _add_monitor(client, headers, path):
    response = client.post("/websites/", headers=headers,
                           json={"url": "https://example.com/%s" % path, "name": path, "frequency": 60})
    return response.get_json()["id"]


def _add_history(app, website_id):
    with app.app_context():
        db.session.add(Metric(website_id=website_id, uptime=0, response_time=120))
        db.session.add(Alert(website_id=website_id, alert_type="down", status="unresolved"))
        db.session.commit()


def test_should_report_how_many_monitors_were_deleted(client):
    headers = _signup(client)
    _add_monitor(client, headers, "a")
    _add_monitor(client, headers, "b")

    response = client.delete("/websites/", headers=headers)

    assert response.get_json() == {"deleted": 2}


def test_should_leave_the_account_with_no_monitors(client):
    headers = _signup(client)
    _add_monitor(client, headers, "a")

    client.delete("/websites/", headers=headers)

    assert client.get("/websites/", headers=headers).get_json() == []


def test_should_delete_the_check_history_and_alerts_of_the_deleted_monitors(app, client):
    headers = _signup(client)
    _add_history(app, _add_monitor(client, headers, "a"))

    client.delete("/websites/", headers=headers)

    with app.app_context():
        assert (Metric.query.count(), Alert.query.count()) == (0, 0)


def test_should_keep_the_monitors_of_other_accounts(app, client):
    mine, theirs = _signup(client), _signup(client)
    _add_monitor(client, mine, "mine")
    _add_monitor(client, theirs, "theirs")

    client.delete("/websites/", headers=mine)

    with app.app_context():
        assert [site.name for site in Website.query.all()] == ["theirs"]


def test_should_refuse_a_request_without_a_session(client):
    response = client.delete("/websites/")

    assert response.status_code == 401
