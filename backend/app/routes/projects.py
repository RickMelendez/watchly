"""Projects: customer apps that send their own telemetry, and the views built from it.

Every query is scoped to a project owned by the signed-in user. A project another user owns answers
404, the same as one that does not exist.
"""
import calendar
import math
import secrets
from collections import defaultdict
from datetime import datetime, timedelta

from flask import request
from flask_restx import Namespace, Resource

from app import db
from app.ingest import hash_key
from app.models import AgentIncident, Project, Span
from app.routes.auth import token_required

projects_ns = Namespace('projects', description="Customer apps that send OpenTelemetry data")

KEY_PREFIX = "wly_"
# A project that sent nothing for this long is shown as idle: the app may be quiet or its exporter stopped.
RECEIVING_WINDOW = timedelta(minutes=5)
# Window (minutes) -> bucket size (seconds). Only these windows are offered, so charts stay readable.
WINDOWS = {15: 30, 60: 60, 360: 300, 1440: 900, 10080: 3600}
DEFAULT_WINDOW = 60
MAX_RUNS = 100
MAX_TRACE_SPANS = 2000
TOP_ROUTES = 15


def _owned_project(user, project_id):
    return Project.query.filter_by(id=project_id, user_id=user.id).first()


def _new_key():
    key = KEY_PREFIX + secrets.token_urlsafe(32)
    return key, hash_key(key), key[:len(KEY_PREFIX) + 6]


def _integration_state(project, now):
    if project.last_received_at is None:
        return "never_received"
    if now - project.last_received_at <= RECEIVING_WINDOW:
        return "receiving"
    return "idle"


def _project_json(project, now):
    return {
        "id": project.id,
        "name": project.name,
        "key_prefix": project.key_prefix,
        "created_at": project.created_at.isoformat() + "Z",
        "last_received_at": project.last_received_at.isoformat() + "Z" if project.last_received_at else None,
        "state": _integration_state(project, now),
    }


@projects_ns.route('', '/')
class ProjectList(Resource):
    @token_required
    def get(self, current_user):
        """Your projects and whether each one is sending data"""
        now = datetime.utcnow()
        projects = Project.query.filter_by(user_id=current_user.id).order_by(Project.created_at).all()
        return [_project_json(p, now) for p in projects], 200

    @token_required
    def post(self, current_user):
        """Create a project. The ingest key is returned once and never shown again."""
        name = str((request.get_json(silent=True) or {}).get("name", "")).strip()
        if not name or len(name) > 100:
            return {"error": "name is required (1-100 characters)"}, 400
        key, key_hash, prefix = _new_key()
        project = Project(user_id=current_user.id, name=name, ingest_key_hash=key_hash,
                          key_prefix=prefix, user_salt=secrets.token_hex(16))
        db.session.add(project)
        db.session.commit()
        return {**_project_json(project, datetime.utcnow()), "ingest_key": key}, 201


@projects_ns.route('/<int:project_id>')
class ProjectItem(Resource):
    @token_required
    def delete(self, current_user, project_id):
        """Delete a project with all of its spans and agent incidents"""
        project = _owned_project(current_user, project_id)
        if not project:
            return {"error": "Project not found"}, 404
        Span.query.filter_by(project_id=project.id).delete()
        AgentIncident.query.filter_by(project_id=project.id).delete()
        db.session.delete(project)
        db.session.commit()
        return {"message": "Project deleted"}, 200


@projects_ns.route('/<int:project_id>/rotate-key')
class RotateKey(Resource):
    @token_required
    def post(self, current_user, project_id):
        """Replace the ingest key. The old key stops working at once."""
        project = _owned_project(current_user, project_id)
        if not project:
            return {"error": "Project not found"}, 404
        key, project.ingest_key_hash, project.key_prefix = _new_key()
        db.session.commit()
        return {**_project_json(project, datetime.utcnow()), "ingest_key": key}, 200


@projects_ns.route('/<int:project_id>/filters')
class Filters(Resource):
    @token_required
    def get(self, current_user, project_id):
        """Services and environments this project has reported in the last 7 days"""
        project = _owned_project(current_user, project_id)
        if not project:
            return {"error": "Project not found"}, 404
        since = datetime.utcnow() - timedelta(days=7)
        base = db.session.query(Span).filter(Span.project_id == project.id, Span.start_time >= since)
        services = sorted(s for (s,) in base.with_entities(Span.service).distinct())
        environments = sorted(e for (e,) in base.with_entities(Span.environment).distinct())
        return {"services": services, "environments": environments}, 200


@projects_ns.route('/<int:project_id>/traffic')
class Traffic(Resource):
    @token_required
    def get(self, current_user, project_id):
        """Requests, latency percentiles, status codes and errors per time bucket, from real server spans.

        Query: minutes (15, 60, 360, 1440, 10080), service, environment, synthetic=include|exclude|only.
        A bucket with no requests reports 0 requests and null latency, never an invented value.
        """
        project = _owned_project(current_user, project_id)
        if not project:
            return {"error": "Project not found"}, 404
        minutes = request.args.get("minutes", DEFAULT_WINDOW, type=int)
        if minutes not in WINDOWS:
            return {"error": "minutes must be one of %s" % sorted(WINDOWS)}, 400
        bucket_seconds = WINDOWS[minutes]
        now = datetime.utcnow()
        start = _floor(now - timedelta(minutes=minutes), bucket_seconds)

        query = Span.query.filter(
            Span.project_id == project.id,
            Span.category == "http",
            Span.kind == "server",
            Span.start_time >= start,
        )
        query = _apply_filters(query)
        spans = query.with_entities(Span.start_time, Span.duration_ms, Span.status, Span.http_status,
                                    Span.http_method, Span.http_route, Span.user_hash,
                                    Span.session_hash).all()

        buckets = defaultdict(list)
        for span in spans:
            buckets[_floor(span.start_time, bucket_seconds)].append(span)
        series = []
        cursor = start
        while cursor <= now:
            series.append(_bucket_json(cursor, buckets.get(cursor, [])))
            cursor += timedelta(seconds=bucket_seconds)

        return {
            "project": _project_json(project, now),
            "window_minutes": minutes,
            "bucket_seconds": bucket_seconds,
            "totals": {**_summary(spans), **_audience(spans, _identity_signal(project.id))},
            "status_codes": _status_codes(spans),
            "routes": _routes(spans),
            "series": series,
        }, 200


@projects_ns.route('/<int:project_id>/runs')
class AgentRuns(Resource):
    @token_required
    def get(self, current_user, project_id):
        """Agent runs (invoke_agent root spans) with their model calls, tokens, tools and retries"""
        project = _owned_project(current_user, project_id)
        if not project:
            return {"error": "Project not found"}, 404
        minutes = request.args.get("minutes", 1440, type=int)
        if minutes not in WINDOWS:
            return {"error": "minutes must be one of %s" % sorted(WINDOWS)}, 400
        since = datetime.utcnow() - timedelta(minutes=minutes)
        roots = _apply_filters(Span.query.filter(
            Span.project_id == project.id,
            Span.operation == "invoke_agent",
            Span.start_time >= since,
        )).order_by(Span.start_time.desc()).limit(MAX_RUNS).all()
        if not roots:
            return [], 200

        children = defaultdict(list)
        for span in Span.query.filter(Span.project_id == project.id,
                                      Span.trace_id.in_({r.trace_id for r in roots})):
            children[span.trace_id].append(span)
        return [_run_json(root, children[root.trace_id]) for root in roots], 200


@projects_ns.route('/<int:project_id>/runs/summary')
class AgentRunSummary(Resource):
    @token_required
    def get(self, current_user, project_id):
        """Every agent run in the window, aggregated: runs and failures over time, duration, tokens per model,
        plus the open incidents. Unlike /runs this is not capped at the latest 100 runs."""
        project = _owned_project(current_user, project_id)
        if not project:
            return {"error": "Project not found"}, 404
        minutes = request.args.get("minutes", 1440, type=int)
        if minutes not in WINDOWS:
            return {"error": "minutes must be one of %s" % sorted(WINDOWS)}, 400
        bucket_seconds = WINDOWS[minutes]
        now = datetime.utcnow()
        start = _floor(now - timedelta(minutes=minutes), bucket_seconds)

        runs = _apply_filters(Span.query.filter(
            Span.project_id == project.id, Span.operation == "invoke_agent",
            Span.parent_span_id.is_(None), Span.start_time >= start,
        )).with_entities(Span.start_time, Span.duration_ms, Span.status).all()
        calls = _apply_filters(Span.query.filter(
            Span.project_id == project.id, Span.category == "llm", Span.start_time >= start,
        )).with_entities(Span.model, Span.status, Span.input_tokens, Span.output_tokens).all()

        buckets = defaultdict(list)
        for run in runs:
            buckets[_floor(run.start_time, bucket_seconds)].append(run)
        series = []
        cursor = start
        while cursor <= now:
            in_bucket = buckets.get(cursor, [])
            series.append({"time": cursor.isoformat() + "Z", "runs": len(in_bucket),
                           "failed": sum(1 for r in in_bucket if r.status == "error")})
            cursor += timedelta(seconds=bucket_seconds)

        durations = sorted(r.duration_ms for r in runs)
        failed = sum(1 for r in runs if r.status == "error")
        return {
            "window_minutes": minutes,
            "bucket_seconds": bucket_seconds,
            "totals": {
                "runs": len(runs),
                "failed": failed,
                "failure_rate": round(failed / len(runs) * 100, 1) if runs else None,
                "p50_ms": _percentile(durations, 50),
                "p95_ms": _percentile(durations, 95),
                "model_calls": len(calls),
                **_token_totals(calls),
            },
            "models": _models(calls),
            "series": series,
            "incidents": [_incident_json(i) for i in _open_incidents([project.id])],
        }, 200


@projects_ns.route('/<int:project_id>/incidents/<int:incident_id>/resolve')
class ResolveAgentIncident(Resource):
    @token_required
    def post(self, current_user, project_id, incident_id):
        """Close an agent incident by hand, for a failure that was fixed without a new run"""
        project = _owned_project(current_user, project_id)
        if not project:
            return {"error": "Project not found"}, 404
        incident = AgentIncident.query.filter_by(id=incident_id, project_id=project.id).first()
        if not incident:
            return {"error": "Incident not found"}, 404
        if incident.status == "open":
            incident.status = "resolved"
            incident.resolved_at = datetime.utcnow()
            db.session.commit()
        return _incident_json(incident), 200


def _open_incidents(project_ids):
    if not project_ids:
        return []
    return (AgentIncident.query
            .filter(AgentIncident.project_id.in_(project_ids), AgentIncident.status == "open")
            .order_by(AgentIncident.last_failure_at.desc()).all())


def _incident_json(incident):
    return {
        "id": incident.id,
        "project_id": incident.project_id,
        "agent": incident.agent,
        "status": incident.status,
        "error_type": incident.error_type,
        "failures": incident.failures,
        "last_trace_id": incident.last_trace_id,
        "opened_at": incident.opened_at.isoformat() + "Z",
        "last_failure_at": incident.last_failure_at.isoformat() + "Z",
        "resolved_at": incident.resolved_at.isoformat() + "Z" if incident.resolved_at else None,
    }


def _token_totals(calls):
    """None means no model call reported tokens, which is different from zero tokens."""
    def total(field):
        values = [getattr(c, field) for c in calls if getattr(c, field) is not None]
        return sum(values) if values else None
    return {"input_tokens": total("input_tokens"), "output_tokens": total("output_tokens")}


def _models(calls):
    grouped = defaultdict(list)
    for call in calls:
        grouped[call.model or "unknown"].append(call)
    rows = [{
        "model": model,
        "calls": len(group),
        "failed": sum(1 for c in group if c.status == "error"),
        **_token_totals(group),
    } for model, group in grouped.items()]
    return sorted(rows, key=lambda row: row["calls"], reverse=True)


@projects_ns.route('/<int:project_id>/traces/<string:trace_id>')
class Trace(Resource):
    @token_required
    def get(self, current_user, project_id, trace_id):
        """Every span of one trace, in start order, with its depth and offset for a waterfall"""
        project = _owned_project(current_user, project_id)
        if not project:
            return {"error": "Project not found"}, 404
        spans = (Span.query.filter_by(project_id=project.id, trace_id=trace_id)
                 .order_by(Span.start_time).limit(MAX_TRACE_SPANS).all())
        if not spans:
            return {"error": "Trace not found"}, 404
        trace_start = spans[0].start_time
        by_id = {s.span_id: s for s in spans}
        return {
            "trace_id": trace_id,
            "duration_ms": round(max(_offset_ms(trace_start, s.start_time) + s.duration_ms for s in spans), 1),
            "spans": [{
                **_span_json(s),
                "depth": _depth(s, by_id),
                "offset_ms": round(_offset_ms(trace_start, s.start_time), 1),
            } for s in spans],
        }, 200


def _apply_filters(query):
    service = request.args.get("service")
    environment = request.args.get("environment")
    synthetic = request.args.get("synthetic", "exclude")
    if service:
        query = query.filter(Span.service == service)
    if environment:
        query = query.filter(Span.environment == environment)
    if synthetic == "exclude":
        query = query.filter(Span.synthetic.is_(False))
    elif synthetic == "only":
        query = query.filter(Span.synthetic.is_(True))
    return query


def _floor(moment, bucket_seconds):
    """Start of the UTC bucket that holds a naive UTC datetime."""
    epoch = calendar.timegm(moment.timetuple())
    return datetime.utcfromtimestamp(epoch - epoch % bucket_seconds)


def _percentile(sorted_values, p):
    if not sorted_values:
        return None
    rank = max(math.ceil(p / 100 * len(sorted_values)) - 1, 0)
    return round(sorted_values[rank], 1)


def _summary(spans):
    durations = sorted(s.duration_ms for s in spans)
    errors = sum(1 for s in spans if s.status == "error")
    users = {s.user_hash for s in spans if s.user_hash}
    return {
        "requests": len(spans),
        "errors": errors,
        "error_rate": round(errors / len(spans) * 100, 2) if spans else None,
        "p50_ms": _percentile(durations, 50),
        "p95_ms": _percentile(durations, 95),
        "p99_ms": _percentile(durations, 99),
        # None means the app does not report enduser.id, which is different from zero users.
        "users": len(users) if users else (0 if not spans else None),
    }


def _identity_signal(project_id):
    """Which audience signal this app has ever sent: "accounts" (enduser.id), "sessions" (session.id) or None.

    Read over the project's whole history, so a quiet window still says "0 accounts", not "not reported".
    """
    def sent(column):
        return db.session.query(Span.id).filter(Span.project_id == project_id, column.isnot(None)).first()

    if sent(Span.user_hash):
        return "accounts"
    if sent(Span.session_hash):
        return "sessions"
    return None


def _audience(spans, identity):
    """Distinct accounts, or sessions when that is the only signal; None means the metric is unavailable."""
    accounts = {s.user_hash for s in spans if s.user_hash}
    sessions = {s.session_hash for s in spans if s.session_hash}
    return {
        "identity": identity,
        "users": len(accounts) if identity == "accounts" else None,
        "sessions": len(sessions) if identity == "sessions" else None,
    }


def _bucket_json(moment, spans):
    return {"t": moment.isoformat() + "Z", **_summary(spans)}


def _status_codes(spans):
    counts = defaultdict(int)
    for span in spans:
        counts[str(span.http_status) if span.http_status else "none"] += 1
    return dict(sorted(counts.items()))


def _routes(spans):
    grouped = defaultdict(list)
    for span in spans:
        grouped[(span.http_method, span.http_route or "unknown")].append(span)
    rows = [{"method": method, "route": route, **_summary(group)} for (method, route), group in grouped.items()]
    rows.sort(key=lambda row: row["requests"], reverse=True)
    return rows[:TOP_ROUTES]


def _run_json(root, spans):
    llm_calls = [s for s in spans if s.category == "llm"]
    tool_calls = [s for s in spans if s.category == "tool"]
    input_tokens = [s.input_tokens for s in llm_calls if s.input_tokens is not None]
    output_tokens = [s.output_tokens for s in llm_calls if s.output_tokens is not None]
    return {
        **_span_json(root),
        "llm_calls": len(llm_calls),
        "tool_calls": len(tool_calls),
        "retries": sum(1 for s in spans if (s.attempt or 1) > 1),
        "failed_spans": sum(1 for s in spans if s.status == "error"),
        "input_tokens": sum(input_tokens) if input_tokens else None,
        "output_tokens": sum(output_tokens) if output_tokens else None,
        "models": sorted({s.model for s in llm_calls if s.model}),
    }


def _span_json(span):
    return {
        "trace_id": span.trace_id,
        "span_id": span.span_id,
        "parent_span_id": span.parent_span_id,
        "name": span.name,
        "service": span.service,
        "environment": span.environment,
        "kind": span.kind,
        "category": span.category,
        "start_time": span.start_time.isoformat() + "Z",
        "duration_ms": round(span.duration_ms, 1),
        "status": span.status,
        "error_type": span.error_type,
        "http_method": span.http_method,
        "http_route": span.http_route,
        "http_status": span.http_status,
        "agent_id": span.agent_id,
        "operation": span.operation,
        "provider": span.provider,
        "model": span.model,
        "tool_name": span.tool_name,
        "input_tokens": span.input_tokens,
        "output_tokens": span.output_tokens,
        "ttft_ms": round(span.ttft_ms, 1) if span.ttft_ms is not None else None,
        "attempt": span.attempt,
        "step": span.step,
    }


def _depth(span, by_id):
    depth, parent = 0, by_id.get(span.parent_span_id)
    while parent is not None and depth < 50:
        depth += 1
        parent = by_id.get(parent.parent_span_id)
    return depth


def _offset_ms(trace_start, moment):
    return (moment - trace_start).total_seconds() * 1000
