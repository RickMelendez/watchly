import os
import re
from urllib.parse import urlparse
from flask import Flask, jsonify, request as flask_request
from sqlalchemy.pool import NullPool
from flask_sqlalchemy import SQLAlchemy
from flask_restx import Api
from dotenv import load_dotenv
from flask_migrate import Migrate
from flask_jwt_extended import JWTManager
from sqlalchemy.orm import sessionmaker
from flask_cors import CORS
from flask_limiter import Limiter


load_dotenv() #Loading env
db = SQLAlchemy(engine_options={"pool_pre_ping": True, "poolclass": NullPool})
migrate = Migrate()
jwt = JWTManager()


def _real_ip():
    """Return the real client IP, respecting proxy X-Forwarded-For headers."""
    xff = flask_request.headers.get("X-Forwarded-For", "")
    return xff.split(",")[0].strip() if xff else flask_request.remote_addr


# Global default: 200 requests/minute per IP. Auth routes override with stricter limits.
# Uses Redis when REDIS_URL env var is set, falls back to
# in-memory for local dev. Redis makes limits accurate across all Gunicorn workers.
limiter = Limiter(
    key_func=_real_ip,
    default_limits=["200 per minute"],
    storage_uri=os.getenv("REDIS_URL", "memory://"),
)

# Define Bearer Authentication for Swagger UI
authorizations = {
    "BearerAuth": {
        "type": "apiKey",
        "name": "Authorization",
        "in": "header",
        "bearerFormat": "JWT",
    }
}

# Initialize API with Bearer Authentication
api = Api(
    title="Watchly API",
    description="API documentation for Watchly",
    authorizations=authorizations,  # Adds Bearer Authentication
    security="BearerAuth",  # Applies authentication globally
    doc="/docs"
)

#Create App
def create_app():
    app = Flask(__name__)
    database_url = os.getenv("DATABASE_URL", "sqlite:///watchly.db")
    # SQLAlchemy 2.1 picks psycopg 3 for a bare postgresql:// URL; the image ships psycopg2.
    for scheme in ("postgres://", "postgresql://"):
        if database_url.startswith(scheme):
            database_url = "postgresql+psycopg2://" + database_url[len(scheme):]

    app.config["SQLALCHEMY_DATABASE_URI"] = database_url
    app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
    app.config["JWT_SECRET_KEY"] = os.getenv("JWT_SECRET_KEY", "supersecretkey")

    # FRONTEND_URL = comma-separated list of allowed origins
    # Set this in the Render environment to your Cloudflare Pages URL
    # e.g. FRONTEND_URL=https://watchly.pages.dev,https://watchly.yourdomain.com
    _frontend_env = os.getenv("FRONTEND_URL", "")
    allowed_origins = [o.strip().rstrip("/") for o in _frontend_env.split(",") if o.strip()]

    # Always allow local development
    for local_origin in ("http://localhost:3000", "http://127.0.0.1:3000"):
        if local_origin not in allowed_origins:
            allowed_origins.append(local_origin)

    # If a Cloudflare Pages production domain is provided, also allow preview
    # deployment subdomains like https://<hash>.<project>.pages.dev.
    cors_origins = list(allowed_origins)
    for origin in allowed_origins:
        host = urlparse(origin).hostname or ""
        if host.endswith(".pages.dev"):
            cors_origins.append(rf"^https://[a-z0-9-]+\.{re.escape(host)}$")

    cors_origins = list(dict.fromkeys(cors_origins))

    CORS(app, resources={r"/*": {"origins": cors_origins}},
            supports_credentials=True,
            expose_headers=["Content-Type", "Authorization"],
            allow_headers=["Content-Type", "Authorization"],
            methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])

    db.init_app(app)  # Bind SQLAlchemy to Flask app
    api.init_app(app)  # Initialize Flask-RESTx API
    migrate.init_app(app, db)
    jwt.init_app(app)
    limiter.init_app(app)

    # Initialize SessionLocal AFTER app & db are set up
    with app.app_context():
        from app.models import User, Website, Metric, Alert, Container, Deployment, Pipeline, Log, SecurityFinding, OtelSpan  # ✅ Ensure models are registered
        global SessionLocal
        SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=db.engine)  # ✅ Fix: Initialize inside app context

    from app.routes.alerts import alerts_ns
    from app.routes.websites import websites_ns
    from app.routes.metrics import metrics_ns
    from app.routes.auth import auth_ns
    from app.routes.status import status_ns
    from app.routes.dashboard import dashboard_ns
    from app.routes.analytics import analytics_ns
    from app.routes.containers import containers_ns
    from app.routes.deployments import deployments_ns
    from app.routes.pipelines import pipelines_ns
    from app.routes.logs import logs_ns
    from app.routes.api_monitoring import api_monitoring_ns
    from app.routes.security import security_ns
    from app.routes.telemetry import telemetry_ns
    from app.routes.billing import billing_ns
    from app.routes.projects import projects_ns

    api.add_namespace(alerts_ns, path="/alerts")  # Register namespaces
    api.add_namespace(websites_ns, path="/websites")
    api.add_namespace(metrics_ns, path="/metrics")
    api.add_namespace(auth_ns, path="/auth")
    api.add_namespace(status_ns, path="/status")
    api.add_namespace(dashboard_ns, path="/dashboard")
    api.add_namespace(analytics_ns, path="/analytics")
    api.add_namespace(containers_ns, path="/containers")
    api.add_namespace(deployments_ns, path="/deployments")
    api.add_namespace(pipelines_ns, path="/pipelines")
    api.add_namespace(logs_ns, path="/logs")
    api.add_namespace(api_monitoring_ns, path="/api-monitoring")
    api.add_namespace(security_ns, path="/security")
    api.add_namespace(telemetry_ns, path="/telemetry")
    api.add_namespace(billing_ns, path="/billing")
    api.add_namespace(projects_ns, path="/projects")

    # Initialise OpenTelemetry HTTP tracing (must be after all namespaces are registered)
    from app.telemetry import setup_telemetry
    setup_telemetry(app)

    from app.cron import register_cron_routes
    register_cron_routes(app)

    from app.ingest import register_ingest_routes
    register_ingest_routes(app)

    @app.route("/", methods=['GET'])
    def index_route():
        return jsonify({"message": "Watchly API is running! Health check passed."}), 200

    @app.route("/status", methods=['GET'])
    def status():
        return jsonify({"message": "Server is running"}), 200

    @app.route("/healthz", methods=["GET"])
    def healthz():
        return jsonify({"ok": True}), 200

    for rule in app.url_map.iter_rules():
        print(f"{rule.endpoint}: {rule.rule}")

    return app
