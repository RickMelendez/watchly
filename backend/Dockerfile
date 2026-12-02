# Build context is the repository root (see render.yaml), so paths start with backend/.
FROM python:3.11

WORKDIR /app
# Copy requirements first for better layer caching
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Copy the rest of the backend code
COPY backend/ .

# The host injects $PORT; this healthcheck verifies readiness.
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD python -c "import os,urllib.request; urllib.request.urlopen(f'http://localhost:{os.getenv(\"PORT\", \"5000\")}/healthz', timeout=5)" || exit 1

# Render's free instance has 512 MB of RAM: two workers fit, four do not.
CMD gunicorn -w ${WEB_CONCURRENCY:-2} -b 0.0.0.0:${PORT:-5000} main:app --log-level=info --timeout 120
