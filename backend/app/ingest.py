"""Telemetry ingestion for customer apps: OTLP/HTTP traces and log lines, both sent with a project key.

One flow for every project and every kind of span: an app's OpenTelemetry exporter sends
POST /v1/traces with its project key, in protobuf (the SDK default) or JSON. HTTP request spans and
GenAI agent spans (gen_ai.* semantic conventions) land in the same Span table.

Only allowlisted metadata is read from each span. Prompts, model output, tool arguments, bodies,
headers, query strings and exception messages are never stored.
"""
import base64
import gzip
import hashlib
import io
import json
import re
from datetime import datetime, timedelta, timezone

from flask import Response, jsonify, request
from google.protobuf.json_format import MessageToDict
from opentelemetry.proto.collector.trace.v1.trace_service_pb2 import (
    ExportTraceServiceRequest,
    ExportTraceServiceResponse,
)
from sqlalchemy.exc import IntegrityError

from app.agent_alerts import process_agent_runs
from app.utils.logger import logger

MAX_BODY_BYTES = 2 * 1024 * 1024
MAX_SPANS_PER_REQUEST = 2000
# Spans older than the retention window or from the future (clock skew) are rejected, not stored.
MAX_SPAN_AGE = timedelta(days=7)
MAX_CLOCK_SKEW = timedelta(minutes=10)
SYNTHETIC_USER_AGENT = "Watchly-Synthetic"
PROTOBUF = "application/x-protobuf"

MAX_LOG_LINES_PER_REQUEST = 500
LOG_LEVELS = ("DEBUG", "INFO", "WARN", "ERROR")
MAX_LOG_NAME_LENGTH = 100
MAX_LOG_MESSAGE_LENGTH = 4000

KIND_NAMES = {1: "internal", 2: "server", 3: "client", 4: "producer", 5: "consumer"}
LLM_OPERATIONS = {"chat", "text_completion", "generate_content", "embeddings"}
ID_SEGMENT = re.compile(r"^(\d+|[0-9a-fA-F-]{16,}|[A-Za-z0-9_-]{24,})$")


def register_ingest_routes(app):
    from app import limiter

    @app.route("/v1/traces", methods=["POST"])
    @limiter.limit("600 per minute", key_func=lambda: _presented_key() or request.remote_addr)
    def ingest_traces():
        project = _project_for_key(_presented_key())
        if project is None:
            return jsonify({"error": "unknown or missing project key"}), 401
        body = _read_body()
        if body is None:
            return jsonify({"error": "body too large"}), 413
        is_protobuf = request.mimetype == PROTOBUF
        try:
            resource_spans = _decode(body, is_protobuf)
        except (ValueError, TypeError) as exc:
            return jsonify({"error": "could not decode OTLP payload: %s" % type(exc).__name__}), 400

        records, rejected = _to_records(resource_spans, project)
        stored = _store(project, records)
        process_agent_runs(project, stored)
        logger.info("Ingest project %s: %d stored, %d rejected", project.id, len(stored), rejected)
        return _otlp_response(is_protobuf, rejected)


    @app.route("/v1/logs", methods=["POST"])
    @limiter.limit("600 per minute", key_func=lambda: _presented_key() or request.remote_addr)
    def ingest_logs():
        """Body: {"logs": [{timestamp, level, service, log_group, message}]}. Invalid lines are
        counted as rejected, not stored, so one bad line never drops the rest of the batch."""
        project = _project_for_key(_presented_key())
        if project is None:
            return jsonify({"error": "unknown or missing project key"}), 401
        body = _read_body()
        if body is None:
            return jsonify({"error": "body too large"}), 413
        try:
            lines = json.loads(body or b"{}").get("logs")
        except (ValueError, AttributeError):
            lines = None
        if not isinstance(lines, list):
            return jsonify({"error": "body must be {\"logs\": [ ... ]}"}), 400

        logs = [_to_log(line, project, datetime.utcnow()) for line in lines[:MAX_LOG_LINES_PER_REQUEST]]
        stored = [log for log in logs if log is not None]
        rejected = len(lines) - len(stored)
        _store_logs(project, stored)
        logger.info("Log ingest project %s: %d stored, %d rejected", project.id, len(stored), rejected)
        return jsonify({"accepted": len(stored), "rejected": rejected}), 200


def hash_key(key):
    return hashlib.sha256(key.encode()).hexdigest()


def _presented_key():
    auth = request.headers.get("Authorization", "")
    if auth.startswith("Bearer "):
        return auth[len("Bearer "):].strip()
    return request.headers.get("X-Watchly-Key", "").strip()


def _project_for_key(key):
    from app.models import Project
    if not key:
        return None
    return Project.query.filter_by(ingest_key_hash=hash_key(key)).first()


def _read_body():
    raw = request.get_data(cache=False)
    if len(raw) > MAX_BODY_BYTES:
        return None
    if request.headers.get("Content-Encoding", "").lower() == "gzip":
        with gzip.GzipFile(fileobj=io.BytesIO(raw)) as stream:
            raw = stream.read(MAX_BODY_BYTES + 1)
        if len(raw) > MAX_BODY_BYTES:
            return None
    return raw


def _decode(body, is_protobuf):
    """Returns OTLP resourceSpans as plain dicts with hex ids, whatever the wire format."""
    if not is_protobuf:
        return json.loads(body or b"{}").get("resourceSpans", [])
    message = ExportTraceServiceRequest()
    message.ParseFromString(body)
    as_dict = MessageToDict(message)
    # MessageToDict writes bytes as base64; OTLP/JSON writes ids as hex.
    for resource_span in as_dict.get("resourceSpans", []):
        for scope_span in resource_span.get("scopeSpans", []):
            for span in scope_span.get("spans", []):
                for field in ("traceId", "spanId", "parentSpanId"):
                    if span.get(field):
                        span[field] = base64.b64decode(span[field]).hex()
    return as_dict.get("resourceSpans", [])


def _to_records(resource_spans, project):
    now = datetime.utcnow()
    records, rejected = [], 0
    for resource_span in resource_spans:
        resource = _attributes(resource_span.get("resource", {}).get("attributes", []))
        for scope_span in resource_span.get("scopeSpans", []):
            for span in scope_span.get("spans", []):
                if len(records) >= MAX_SPANS_PER_REQUEST:
                    rejected += 1
                    continue
                record = _to_record(span, resource, project, now)
                if record is None:
                    rejected += 1
                else:
                    records.append(record)
    return records, rejected


def _to_record(span, resource, project, now):
    trace_id, span_id = span.get("traceId", ""), span.get("spanId", "")
    if len(trace_id) != 32 or len(span_id) != 16:
        return None
    start = _from_nanos(span.get("startTimeUnixNano"))
    end = _from_nanos(span.get("endTimeUnixNano"))
    if start is None or end is None or start < now - MAX_SPAN_AGE or start > now + MAX_CLOCK_SKEW:
        return None

    attrs = _attributes(span.get("attributes", []))
    kind = _kind(span.get("kind"))
    operation = attrs.get("gen_ai.operation.name")
    method = attrs.get("http.request.method") or attrs.get("http.method")
    http_status = _int(attrs.get("http.response.status_code") or attrs.get("http.status_code"))
    status_code = span.get("status", {}).get("code")
    is_error = status_code in (2, "STATUS_CODE_ERROR") or (kind == "server" and (http_status or 0) >= 500)
    error_type = attrs.get("error.type") or (str(http_status) if is_error and http_status else None)
    user_id = attrs.get("enduser.id") or attrs.get("user.id")

    return {
        "project_id": project.id,
        "trace_id": trace_id,
        "span_id": span_id,
        "parent_span_id": span.get("parentSpanId") or None,
        "service": _cut(resource.get("service.name") or "unknown", 100),
        "environment": _cut(resource.get("deployment.environment.name")
                            or resource.get("deployment.environment") or "unknown", 50),
        "name": _cut(span.get("name") or "unnamed", 200),
        "kind": kind,
        "category": _category(operation, method),
        "start_time": start,
        "duration_ms": max((end - start).total_seconds() * 1000, 0.0),
        "status": "error" if is_error else "ok",
        "error_type": _cut(error_type, 100),
        "http_method": _cut(method, 10),
        "http_route": _cut(_route(attrs) if method else None, 200),
        "http_status": http_status,
        "synthetic": str(attrs.get("user_agent.original") or attrs.get("http.user_agent") or "")
                     .startswith(SYNTHETIC_USER_AGENT),
        "user_hash": _pseudonym(project.user_salt, user_id),
        "session_hash": _pseudonym(project.user_salt, attrs.get("session.id")),
        "agent_id": _cut(attrs.get("gen_ai.agent.id"), 100),
        "operation": _cut(operation, 50),
        "provider": _cut(attrs.get("gen_ai.provider.name") or attrs.get("gen_ai.system"), 50),
        "model": _cut(attrs.get("gen_ai.response.model") or attrs.get("gen_ai.request.model"), 100),
        "tool_name": _cut(attrs.get("gen_ai.tool.name"), 100),
        "input_tokens": _int(attrs.get("gen_ai.usage.input_tokens")),
        "output_tokens": _int(attrs.get("gen_ai.usage.output_tokens")),
        "ttft_ms": _float(attrs.get("watchly.gen_ai.ttft_ms")),
        "attempt": _int(attrs.get("watchly.attempt")),
        "step": _cut(attrs.get("watchly.step"), 50),
        "received_at": now,
    }


def _store(project, records):
    """Inserts new spans and returns the records it stored.

    Spans an exporter re-sends after a timeout are skipped, not duplicated, and are not returned, so
    a re-sent failed run does not count as a second failure.
    """
    from app import db
    from app.models import Span
    if records:
        trace_ids = {r["trace_id"] for r in records}
        existing = {
            (t, s) for t, s in db.session.query(Span.trace_id, Span.span_id)
            .filter(Span.project_id == project.id, Span.trace_id.in_(trace_ids))
        }
        records = [r for r in records if (r["trace_id"], r["span_id"]) not in existing]
    project.last_received_at = datetime.utcnow()
    db.session.add_all(Span(**r) for r in records)
    try:
        db.session.commit()
        return records
    except IntegrityError:
        # A concurrent request stored some of the same spans; keep the rest one by one.
        db.session.rollback()
        return _store_one_by_one(project, records)


def _store_one_by_one(project, records):
    from app import db
    from app.models import Span
    stored = []
    for record in records:
        db.session.add(Span(**record))
        try:
            db.session.commit()
            stored.append(record)
        except IntegrityError:
            db.session.rollback()
    project.last_received_at = datetime.utcnow()
    db.session.commit()
    return stored


def _to_log(line, project, now):
    from app.models import Log
    if not isinstance(line, dict):
        return None
    level = str(line.get("level", "INFO")).upper()
    service, log_group, message = line.get("service", "app"), line.get("log_group"), line.get("message")
    timestamp = _parse_log_time(line.get("timestamp"))
    names_ok = all(isinstance(name, str) and name.strip() and len(name) <= MAX_LOG_NAME_LENGTH
                   for name in (service, log_group))
    if (level not in LOG_LEVELS or not names_ok or not isinstance(message, str) or not message.strip()
            or timestamp is None or timestamp < now - MAX_SPAN_AGE or timestamp > now + MAX_CLOCK_SKEW):
        return None
    return Log(user_id=project.user_id, level=level, service=service.strip(), log_group=log_group.strip(),
               message=message[:MAX_LOG_MESSAGE_LENGTH], timestamp=timestamp)


def _parse_log_time(value):
    """ISO 8601 with a Z or an offset, stored as naive UTC like every other timestamp here."""
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return parsed
    return parsed.astimezone(timezone.utc).replace(tzinfo=None)


def _store_logs(project, logs):
    from app import db
    project.last_received_at = datetime.utcnow()
    db.session.add_all(logs)
    db.session.commit()


def _otlp_response(is_protobuf, rejected):
    message = ExportTraceServiceResponse()
    if rejected:
        message.partial_success.rejected_spans = rejected
        message.partial_success.error_message = "spans outside the accepted time window or over the per-request limit"
    if is_protobuf:
        return Response(message.SerializeToString(), status=200, mimetype=PROTOBUF)
    return jsonify(MessageToDict(message)), 200


def _attributes(items):
    out = {}
    for item in items:
        value = item.get("value", {})
        for field in ("stringValue", "intValue", "doubleValue", "boolValue"):
            if field in value:
                out[item.get("key")] = value[field]
                break
    return out


def _kind(value):
    if isinstance(value, str):
        return value.replace("SPAN_KIND_", "").lower() or "internal"
    return KIND_NAMES.get(value, "internal")


def _category(operation, method):
    if operation == "invoke_agent":
        return "agent"
    if operation in LLM_OPERATIONS:
        return "llm"
    if operation == "execute_tool":
        return "tool"
    return "http" if method else "other"


def _route(attrs):
    """Prefer the framework's route template; otherwise collapse ids so /orders/42 and /orders/43 group."""
    if attrs.get("http.route"):
        return attrs["http.route"]
    path = str(attrs.get("url.path") or attrs.get("http.target") or "").split("?")[0]
    if not path:
        return None
    return "/".join("{id}" if ID_SEGMENT.match(part) else part for part in path.split("/"))


def _pseudonym(salt, user_id):
    if user_id in (None, ""):
        return None
    return hashlib.sha256((salt + str(user_id)).encode()).hexdigest()[:16]


def _from_nanos(value):
    try:
        return datetime.utcfromtimestamp(int(value) / 1e9)
    except (TypeError, ValueError, OverflowError, OSError):
        return None


def _int(value):
    try:
        return int(value) if value is not None else None
    except (TypeError, ValueError):
        return None


def _float(value):
    try:
        return float(value) if value is not None else None
    except (TypeError, ValueError):
        return None


def _cut(value, length):
    return None if value is None else str(value)[:length]
