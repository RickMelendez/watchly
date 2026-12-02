"""Incidents and emails for failed agent runs.

A run is the root invoke_agent span of a trace. A failed run opens an incident for its agent, or
counts toward the one already open, so a failing agent sends one email, not one per run. The next
run of that agent that succeeds resolves the incident and sends a recovery email.

Alerting must never cost the customer their telemetry: ingestion calls this after the spans are
stored, and any failure here is logged and swallowed.
"""
import asyncio
import threading
from datetime import datetime

from app.utils.logger import logger

ROOT_OPERATION = "invoke_agent"


def process_agent_runs(project, records):
    """Updates incidents from newly stored span records. Returns the emails it queued."""
    from app import db
    try:
        runs = sorted((r for r in records if _is_run(r)), key=lambda r: r["start_time"])
        emails = [email for run in runs for email in _apply_run(project, run)]
        db.session.commit()
    except Exception as exc:
        db.session.rollback()
        logger.error("Agent alerting failed for project %s: %s", project.id, type(exc).__name__)
        return []
    for email in emails:
        _send_in_background(*email)
    return emails


def _is_run(record):
    return record.get("operation") == ROOT_OPERATION and not record.get("parent_span_id")


def _apply_run(project, run):
    from app import db
    from app.models import AgentIncident
    agent = run.get("agent_id") or run["name"]
    incident = AgentIncident.query.filter_by(project_id=project.id, agent=agent, status="open").first()

    if run["status"] == "error":
        if incident:
            incident.failures += 1
            incident.error_type = run.get("error_type") or incident.error_type
            incident.last_trace_id = run["trace_id"]
            incident.last_failure_at = max(incident.last_failure_at, run["start_time"])
            return []
        db.session.add(AgentIncident(
            project_id=project.id, agent=agent, error_type=run.get("error_type"),
            last_trace_id=run["trace_id"], opened_at=run["start_time"], last_failure_at=run["start_time"],
        ))
        return [_opened_email(project, agent, run)]

    # A success that started before the last failure (a late, out-of-order batch) proves nothing.
    if incident and run["start_time"] >= incident.last_failure_at:
        incident.status = "resolved"
        incident.resolved_at = datetime.utcnow()
        return [_resolved_email(project, agent, incident)]
    return []


def _opened_email(project, agent, run):
    subject = f"Agent {agent} failed in {project.name}"
    body = (
        f"An agent run failed in your Watchly project {project.name}.\n\n"
        f"Agent: {agent}\n"
        f"Error type: {run.get('error_type') or 'not reported'}\n"
        f"Started: {run['start_time']:%Y-%m-%d %H:%M} UTC\n\n"
        "Open Agent runs in Watchly to see each step of the run. "
        "You will get one more email when a later run of this agent succeeds."
    )
    return _owner_email(project), subject, body


def _resolved_email(project, agent, incident):
    subject = f"Agent {agent} is running again in {project.name}"
    body = (
        f"A run of {agent} in {project.name} succeeded after "
        f"{incident.failures} failed run{'s' if incident.failures != 1 else ''}.\n\n"
        f"First failure: {incident.opened_at:%Y-%m-%d %H:%M} UTC\n"
        f"Last failure: {incident.last_failure_at:%Y-%m-%d %H:%M} UTC"
    )
    return _owner_email(project), subject, body


def _owner_email(project):
    from app import db
    from app.models import User
    user = db.session.get(User, project.user_id)
    return user.email if user else None


def _send_in_background(to_email, subject, body):
    """Ingestion answers the exporter right away; Resend can take seconds."""
    if not to_email:
        return

    def send():
        from app.utils.email_utils import send_email
        try:
            asyncio.run(send_email(to_email, subject, body))
        except Exception as exc:
            logger.error("Agent alert email failed: %s", type(exc).__name__)

    threading.Thread(target=send, daemon=True).start()
