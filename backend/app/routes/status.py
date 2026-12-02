from flask_restx import Namespace, Resource
import requests
from app import db
from app.models import Metric, Website
from app.routes.auth import token_required

status_ns = Namespace("status", description="Website status monitoring")

CHECK_TIMEOUT_SECONDS = 5


@status_ns.route("/<path:url>")
class WebsiteStatus(Resource):
    @token_required
    def get(self, url, current_user):
        """Check one of your own monitored websites now and store the result"""
        # Only URLs the user already monitors: otherwise this endpoint would fetch any address
        # on the server's behalf (SSRF) and write metrics into other users' websites.
        website = Website.query.filter_by(url=url, user_id=current_user.id).first()
        if not website:
            return {"error": "Not one of your monitored websites"}, 404
        try:
            response = requests.get(url, timeout=CHECK_TIMEOUT_SECONDS)
        except requests.exceptions.RequestException:
            return {"status": "offline", "response_time": None, "status_code": None}, 200

        response_time = response.elapsed.total_seconds() * 1000
        is_online = 1.0 if response.status_code == 200 else 0.0
        db.session.add(Metric(website_id=website.id, response_time=response_time, uptime=is_online))
        db.session.commit()
        return {
            "status": "online" if is_online else "offline",
            "response_time": response_time,
            "status_code": response.status_code,
        }, 200
