import os
import json
from flask import request
from flask_restx import Namespace, Resource
from app.routes.auth import token_required
from app.models import Log
from app import db

logs_ns = Namespace('logs', description="Log Management")


@logs_ns.route('/')
class LogList(Resource):
    @token_required
    def get(self, current_user):
        """List logs for the authenticated user (newest first, limit 200)"""
        level = request.args.get('level', '').upper()
        search = request.args.get('search', '').lower()

        query = Log.query.filter_by(user_id=current_user.id)
        if level and level != 'ALL':
            query = query.filter(Log.level == level)

        logs = query.order_by(Log.timestamp.desc()).limit(200).all()

        if search:
            logs = [l for l in logs if search in l.message.lower() or search in l.service.lower()]

        return [_serialize(l) for l in logs], 200

    @token_required
    def post(self, current_user):
        """Create a new log entry"""
        data = request.get_json() or {}
        if not data.get('message'):
            return {"error": "message is required"}, 400

        log = Log(
            user_id=current_user.id,
            level=data.get('level', 'INFO').upper(),
            service=data.get('service', 'app'),
            message=data['message'],
        )
        db.session.add(log)
        db.session.commit()
        return _serialize(log), 201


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
        "message": l.message,
        "timestamp": l.timestamp.isoformat() if l.timestamp else None,
    }
