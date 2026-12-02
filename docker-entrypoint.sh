#!/bin/sh
set -e

mkdir -p /data/woob /data/db

if [ "$(id -u)" = "0" ]; then
    chown -R appuser:appuser /data 2>/dev/null || true
    if su -s /bin/sh appuser -c "test -w /data/db" 2>/dev/null; then
        exec su -s /bin/sh appuser -c "exec python -m app.main"
    else
        echo "Warning: /data/db is not writable by appuser (host bind-mount permissions); running as root." >&2
        exec python -m app.main
    fi
fi

exec python -m app.main
