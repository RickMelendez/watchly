"""The retention job must also prune customer telemetry, the table that grows fastest."""
import uuid
from datetime import datetime, timedelta

import pytest

from app import create_app, db
from app.cron import SPAN_RETENTION_DAYS, _delete_old_rows
from app.models import Project, Span, User


@pytest.fixture
def app(tmp_path, monkeypatch):
    # The URL must be set before create_app reads it, so the suite never touches instance/watchly.db.
    monkeypatch.setenv("DATABASE_URL", "sqlite:///%s" % (tmp_path / "retention.db"))
    application = create_app()
    with application.app_context():
        db.create_all()
    return application


def _span(project_id, age):
    return Span(project_id=project_id, trace_id=uuid.uuid4().hex, span_id=uuid.uuid4().hex[:16],
                name="GET /", kind="server", category="http", start_time=datetime.utcnow() - age,
                duration_ms=5.0)


def _project():
    user = User(name="Owner", email="owner-%s@example.test" % uuid.uuid4().hex[:8], password_hash="x")
    db.session.add(user)
    db.session.flush()
    project = Project(user_id=user.id, name="App", ingest_key_hash=uuid.uuid4().hex,
                      key_prefix="wly_test", user_salt=uuid.uuid4().hex)
    db.session.add(project)
    db.session.flush()
    return project


def test_should_delete_customer_spans_older_than_retention_and_keep_recent_ones(app):
    with app.app_context():
        project = _project()
        db.session.add_all([_span(project.id, timedelta(days=SPAN_RETENTION_DAYS + 1)),
                            _span(project.id, timedelta(hours=1))])
        db.session.commit()

    _delete_old_rows(app)

    with app.app_context():
        assert Span.query.count() == 1
