from flask import request
from flask_restx import Namespace, Resource, fields
from app.models import Metric, Website
from app import db
from datetime import datetime, timedelta
from collections import defaultdict
from app.routes.auth import token_required

metrics_ns = Namespace('metrics', description="Website Metrics Endpoints")
sites_ns = Namespace('sites', description="Manage Monitoring Frequency")

# Models
metric_model = metrics_ns.model("Metric", {
    "id": fields.Integer,
    "website_id": fields.Integer,
    "uptime": fields.Float,
    "response_time": fields.Float,
    "timestamp": fields.DateTime
})

create_metric_model = metrics_ns.model("CreateMetric", {
    "website_id": fields.Integer(required=True, description="Website ID"),
    "response_time": fields.Float(required=True, description="Response time in ms"),
    "uptime": fields.Float(required=True, description="Uptime status (1=Up, 0=Down)")
})

# Route to fetch all metrics for a specific website
@metrics_ns.route('', '/')
@metrics_ns.route('', '/')
class GetMetrics(Resource):
    @metrics_ns.response(200, "Metrics retrieved successfully!", [metric_model])
    @metrics_ns.response(400, "Website ID is required")
    @token_required
    def get(self, current_user):
        """Fetch all metrics for a specific website"""
        website_id = request.args.get('website_id', type=int)
        limit = request.args.get('limit', type=int, default=10)  # Fetch last 10 records

        if not website_id:
            return {"error": "Website ID is required"}, 400

        # Only let a user read metrics for their own websites
        if not Website.query.filter_by(id=website_id, user_id=current_user.id).first():
            return {"error": "Website not found"}, 404

        query = Metric.query.filter_by(website_id=website_id).order_by(Metric.timestamp.desc())

        if limit > 0:
            query = query.limit(limit)  # Fix: limit must be applied to the query object

        metrics = query.all()

        if not metrics:
            return [{
                "id": None,
                "website_id": website_id,
                "uptime": 0.0,  # Ensure numeric uptime (float)
                "response_time": 0.0,  # Ensure numeric response time
                "timestamp": None  # No timestamp available
            }], 200

        return [{
            "id": metric.id,
            "website_id": metric.website_id,
            "uptime": float(metric.uptime),  # Ensure numeric uptime
            "response_time": float(metric.response_time),  #  Ensure numeric response time
            "timestamp": metric.timestamp.isoformat()
        } for metric in metrics], 200

# Route to add a new metric
@metrics_ns.route('/add')
class AddMetric(Resource):
    @metrics_ns.expect(create_metric_model)
    @metrics_ns.response(201, "Metric added successfully!", metric_model)
    @metrics_ns.response(400, "Missing required fields")
    @token_required
    def post(self, current_user):
        """Add a new metric for a website"""
        data = request.get_json()
        website_id = data.get('website_id')
        response_time = data.get('response_time')
        uptime = data.get('uptime')

        if not website_id or response_time is None or uptime is None:
            return {"error": "Missing required fields"}, 400

        # Only let a user write metrics for their own websites
        if not Website.query.filter_by(id=website_id, user_id=current_user.id).first():
            return {"error": "Website not found"}, 404

        new_metric = Metric(
            website_id=website_id,
            response_time=response_time,
            uptime=uptime,
            timestamp=datetime.utcnow()
        )

        db.session.add(new_metric)
        db.session.commit()

        return {
            "message": "Metric added successfully!",
            "metric": {
                "id": new_metric.id,
                "website_id": new_metric.website_id,
                "response_time": new_metric.response_time,
                "uptime": new_metric.uptime,
                "timestamp": new_metric.timestamp.isoformat()
            }
        }, 201

# Route to fetch REAL per-day uptime history (no fabricated data)
@metrics_ns.route('/uptime-history')
class UptimeHistory(Resource):
    @metrics_ns.response(200, "Uptime history retrieved successfully!")
    @metrics_ns.response(400, "Website ID is required")
    @metrics_ns.response(404, "Website not found")
    @token_required
    def get(self, current_user):
        """Return real per-day uptime status for the last N days for a website.

        Each day is bucketed from the stored Metric rows (the monitor records one
        every 30s). A day with no checks is reported as "no_data" — never faked.
        """
        website_id = request.args.get('website_id', type=int)
        days = request.args.get('days', type=int, default=90)

        if not website_id:
            return {"error": "Website ID is required"}, 400

        # Only let a user see history for their own websites
        website = Website.query.filter_by(id=website_id, user_id=current_user.id).first()
        if not website:
            return {"error": "Website not found"}, 404

        days = max(1, min(days, 365))  # clamp to a sane range
        cutoff = datetime.utcnow() - timedelta(days=days)

        metrics = (
            Metric.query
            .filter(Metric.website_id == website_id, Metric.timestamp >= cutoff)
            .order_by(Metric.timestamp.asc())
            .all()
        )

        # Bucket uptime samples by calendar day (UTC)
        buckets = defaultdict(list)
        for m in metrics:
            buckets[m.timestamp.date()].append(m.uptime)

        history = []
        today = datetime.utcnow().date()
        for i in range(days - 1, -1, -1):  # oldest -> today
            day = today - timedelta(days=i)
            samples = buckets.get(day)
            if not samples:
                history.append({"date": day.isoformat(), "status": "no_data", "uptime": None})
                continue
            avg = sum(samples) / len(samples)
            if avg >= 0.99:
                status = "operational"
            elif avg >= 0.5:
                status = "degraded"
            else:
                status = "down"
            history.append({
                "date": day.isoformat(),
                "status": status,
                "uptime": round(avg * 100, 2),
            })

        # Overall uptime across the whole window (only counting days with data)
        all_samples = [u for samples in buckets.values() for u in samples]
        overall_uptime = round(sum(all_samples) / len(all_samples) * 100, 2) if all_samples else None

        # Most recent down sample = last incident
        last_down = (
            Metric.query
            .filter(Metric.website_id == website_id, Metric.uptime == 0)
            .order_by(Metric.timestamp.desc())
            .first()
        )

        # Currently down? = latest sample is a 0
        latest = (
            Metric.query
            .filter_by(website_id=website_id)
            .order_by(Metric.timestamp.desc())
            .first()
        )

        return {
            "website_id": website_id,
            "days": days,
            "history": history,
            "overall_uptime": overall_uptime,
            "last_incident": last_down.timestamp.isoformat() if last_down else None,
            "currently_down": bool(latest and latest.uptime == 0),
        }, 200


@sites_ns.route('/<int:website_id>/frequency')
class UpdateFrequency(Resource):
    @token_required
    def patch(self, current_user, website_id):
        """ Update website monitoring frequency (Only the user who added the website can update it) """
        data = request.get_json()
        new_frequency = data.get("frequency")

        # Validate the requested frequency
        allowed_frequencies = [10, 30, 60, 300, 600, 1800, 3600]
        if new_frequency not in allowed_frequencies:
            return {"error": "Invalid frequency. Choose from 10, 30, 60, 300, 600, 1800, 3600 seconds."}, 400

        # Check if the website exists and belongs to the user making the request
        website = Website.query.filter_by(id=website_id, user_id=current_user.id).first()
        if not website:
            return {"error": "Unauthorized: You can only update frequency for your own websites."}, 403

        # Update frequency
        website.frequency = new_frequency
        db.session.commit()

        return {"message": f"Monitoring frequency updated to {new_frequency} seconds for {website.url}."}, 200

