# Stage 1: Build React + TypeScript + Tailwind frontend
FROM node:22-alpine AS frontend-builder

WORKDIR /frontend
COPY frontend/package*.json ./
RUN npm install --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# Stage 2: Python runtime with FastAPI + Woob
FROM python:3.11-slim

# Install system dependencies required for woob, cryptography, lxml, gnupg, etc.
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    g++ \
    libxml2-dev \
    libxslt-dev \
    libffi-dev \
    libssl-dev \
    git \
    gnupg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy requirements and install dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Create non-root user and data directories
RUN groupadd --system appuser && useradd --system --gid appuser --create-home appuser \
    && mkdir -p /data/woob /data/db \
    && chown -R appuser:appuser /app /data

# Set environment variables so Woob uses the mounted volume for config and modules
ENV WOOB_WORKDIR=/data/woob
ENV WOOB_DATADIR=/data/woob
ENV PORT=8452

# Expose port 8452 for FastAPI
EXPOSE 8452

# Copy application source code, Alembic migrations, and built frontend assets
COPY --chown=appuser:appuser alembic.ini /app/alembic.ini
COPY --chown=appuser:appuser alembic /app/alembic
COPY --chown=appuser:appuser app /app/app
COPY --from=frontend-builder --chown=appuser:appuser /frontend/dist /app/frontend/dist
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh && chmod +x /usr/local/bin/docker-entrypoint.sh

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
