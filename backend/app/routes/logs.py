import json
import os
from datetime import datetime, timezone

from flask import request
from flask_restx import Namespace, Resource
from sqlalchemy import func, or_
from app.routes.auth import token_required
from app.models import Log
from app import db

logs_ns = Namespace('logs', description="Log Management")

LEVELS = ("DEBUG", "INFO", "WARN", "ERROR")
DEFAULT_GROUP = "default"
MAX_NAME_LENGTH = 100
MAX_LINES = 200


@logs_ns.route('/')
class LogList(Resource):
    @token_required
    def get(self, current_user):
        """List logs, newest first (up to 200), filtered by level, group, text and time range.

        since and until are ISO 8601 times; send them with a Z or an offset, naive ones count as UTC.
        """
        level = request.args.get('level', '').upper()
        search = request.args.get('search', '').strip()
        log_group = request.args.get('log_group', '').strip()
        try:
            since = _parse_time(request.args.get('since'))
            until = _parse_time(request.args.get('until'))
        except ValueError:
            return {"error": "since and until must be ISO 8601 times, for example 2026-12-04T13:00:00Z"}, 400

        query = Log.query.filter_by(user_id=current_user.id)
        if level and level != 'ALL':
            query = query.filter(Log.level == level)
        if log_group:
            query = query.filter(Log.log_group == log_group)
        if since:
            query = query.filter(Log.timestamp >= since)
        if until:
            query = query.filter(Log.timestamp <= until)
        if search:
            pattern = "%" + search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
            query = query.filter(or_(Log.message.ilike(pattern, escape="\\"),
                                     Log.service.ilike(pattern, escape="\\")))

        logs = query.order_by(Log.timestamp.desc()).limit(MAX_LINES).all()
        return [_serialize(l) for l in logs], 200

    @token_required
    def post(self, current_user):
        """Create a log line. Body: message (required), level, service, log_group."""
        data = request.get_json(silent=True) or {}
        message = data.get('message')
        if not isinstance(message, str) or not message.strip():
            return {"error": "message is required"}, 400
        level = str(data.get('level', 'INFO')).upper()
        if level not in LEVELS:
            return {"error": "level must be one of " + ", ".join(LEVELS)}, 400
        service = data.get('service', 'app')
        log_group = data.get('log_group', DEFAULT_GROUP)
        for field, value in (("service", service), ("log_group", log_group)):
            if not isinstance(value, str) or not value.strip() or len(value) > MAX_NAME_LENGTH:
                return {"error": "%s must be 1 to %d characters" % (field, MAX_NAME_LENGTH)}, 400

        log = Log(
            user_id=current_user.id,
            level=level,
            service=service.strip(),
            log_group=log_group.strip(),
            message=message,
        )
        db.session.add(log)
        db.session.commit()
        return _serialize(log), 201


@logs_ns.route('/groups')
class LogGroups(Resource):
    @token_required
    def get(self, current_user):
        """List the account's log groups with how many lines each holds"""
        rows = (
            db.session.query(Log.log_group, func.count(Log.id))
            .filter(Log.user_id == current_user.id)
            .group_by(Log.log_group)
            .order_by(Log.log_group)
            .all()
        )
        return [{"log_group": group, "count": count} for group, count in rows], 200


@logs_ns.route('/<int:log_id>')
class LogItem(Resource):
    @token_required
    def delete(self, current_user, log_id):
        """Delete a log entry"""
        log = Log.query.filter_by(id=log_id, user_id=current_user.id).first()
        if not log:
            return {"error": "Not found"}, 404
        db.session.delete(log)
        db.session.commit()
        return {"message": "Deleted"}, 200


@logs_ns.route('/clear')
class LogClear(Resource):
    @token_required
    def delete(self, current_user):
        """Clear all logs for the user"""
        Log.query.filter_by(user_id=current_user.id).delete()
        db.session.commit()
        return {"message": "Cleared"}, 200


@logs_ns.route('/analyze')
class LogAnalyze(Resource):
    @token_required
    def post(self, current_user):
        """Analyze recent logs with AI and return a plain-English briefing"""
        logs = (
            Log.query
            .filter_by(user_id=current_user.id)
            .order_by(Log.timestamp.desc())
            .limit(100)
            .all()
        )

        if not logs:
            return {
                "health_score": 100,
                "health_label": "No Data",
                "summary": "No logs found. Add log entries to get AI analysis.",
                "anomalies": [],
                "predictions": [],
                "recommendations": ["Start logging events from your services to enable AI analysis."],
                "log_breakdown": {"ERROR": 0, "WARN": 0, "INFO": 0, "DEBUG": 0},
            }, 200

        # Build breakdown counts
        breakdown = {"ERROR": 0, "WARN": 0, "INFO": 0, "DEBUG": 0}
        for l in logs:
            lvl = l.level.upper() if l.level else "INFO"
            if lvl in breakdown:
                breakdown[lvl] += 1

        openai_key = os.getenv("OPENAI_API_KEY", "")

        if not openai_key:
            # Smart fallback when no API key is configured
            return _fallback_analysis(logs, breakdown), 200

        # Build a compact log dump for the prompt (latest 100, truncated messages)
        log_lines = []
        for l in logs:
            ts = l.timestamp.strftime("%Y-%m-%dT%H:%M:%S") if l.timestamp else "N/A"
            msg = (l.message or "")[:200]
            log_lines.append(f"[{ts}] [{l.level}] [{l.service}] {msg}")

        log_text = "\n".join(log_lines)

        prompt = f"""You are an expert DevOps engineer analyzing application logs.

Analyze the following logs and respond ONLY with a valid JSON object — no markdown, no explanation, just JSON.

JSON structure required:
{{
  "health_score": <integer 0-100>,
  "health_label": "<Healthy|Degraded|Critical>",
  "summary": "<2-3 sentence plain English overview of what's happening>",
  "anomalies": ["<anomaly 1>", "<anomaly 2>"],
  "predictions": ["<prediction 1>", "<prediction 2>"],
  "recommendations": ["<action 1>", "<action 2>", "<action 3>"]
}}

Rules:
- health_score: 100 = perfect, 0 = everything broken. Base it on error/warn ratio.
- anomalies: unusual patterns, spikes, repeated errors. Empty array if none.
- predictions: what might break next if unaddressed. Empty array if system is healthy.
- recommendations: concrete, actionable fixes a dev can do today.

LOGS:
{log_text}
"""

        try:
            from openai import OpenAI
            client = OpenAI(api_key=openai_key)
            response = client.chat.completions.create(
                model="gpt-4o-mini",
                messages=[{"role": "user", "content": prompt}],
                temperature=0.3,
                max_tokens=800,
            )
            raw = response.choices[0].message.content.strip()
            # Strip markdown code fences if present
            if raw.startswith("```"):
                raw = raw.split("```")[1]
                if raw.startswith("json"):
                    raw = raw[4:]
            result = json.loads(raw)
            result["log_breakdown"] = breakdown
            return result, 200
        except Exception as e:
            # If OpenAI call fails for any reason, fall back to rule-based analysis
            return _fallback_analysis(logs, breakdown), 200


def _fallback_analysis(logs, breakdown):
    """Rule-based analysis when OpenAI is not available."""
    total = len(logs)
    errors = breakdown["ERROR"]
    warns = breakdown["WARN"]

    # Health score: start at 100, deduct for errors and warns
    health_score = max(0, 100 - (errors * 10) - (warns * 3))
    if health_score >= 80:
        health_label = "Healthy"
    elif health_score >= 50:
        health_label = "Degraded"
    else:
        health_label = "Critical"

    # Find repeated error messages
    error_messages = [l.message for l in logs if l.level == "ERROR"]
    warn_messages = [l.message for l in logs if l.level == "WARN"]

    anomalies = []
    if errors > 0:
        anomalies.append(f"{errors} ERROR{'s' if errors > 1 else ''} detected across your services")
    if warns > 5:
        anomalies.append(f"High warning volume — {warns} WARN entries in the last 100 logs")
    if errors > 3:
        anomalies.append("Repeated errors suggest a persistent issue, not a one-off failure")

    predictions = []
    if errors > 5:
        predictions.append("Service degradation likely if errors continue at this rate")
    if warns > 10:
        predictions.append("Warnings at this volume may escalate to errors within the next hour")

    recommendations = []
    if errors > 0:
        recommendations.append("Investigate ERROR logs immediately — start with the most recent")
    if warns > 0:
        recommendations.append("Review WARN entries to prevent them from becoming errors")
    if errors == 0 and warns == 0:
        recommendations.append("System looks clean. Consider adding more granular DEBUG logging for visibility")
    recommendations.append("Set up OPENAI_API_KEY environment variable for AI-powered analysis")

    services = list(set(l.service for l in logs if l.service))
    summary = (
        f"Analyzed {total} log entries across {len(services)} service(s): {', '.join(services[:5])}. "
        f"Found {errors} error(s) and {warns} warning(s). "
        f"System health is {health_label.lower()} with a score of {health_score}/100."
    )

    return {
        "health_score": health_score,
        "health_label": health_label,
        "summary": summary,
        "anomalies": anomalies,
        "predictions": predictions,
        "recommendations": recommendations,
        "log_breakdown": breakdown,
    }


def _serialize(l):
    return {
        "id": l.id,
        "level": l.level,
        "service": l.service,
        "log_group": l.log_group,
        "message": l.message,
        # Stored as naive UTC; the Z keeps browsers from reading it as local time.
        "timestamp": l.timestamp.isoformat() + "Z" if l.timestamp else None,
    }


def _parse_time(value):
    """ISO 8601 text to the naive UTC datetime the table stores; None when absent."""
    if not value:
        return None
    parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    if parsed.tzinfo:
        parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
    return parsed
