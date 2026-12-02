import json
from fastapi.testclient import TestClient

from app.db import get_backends, get_db_connection, save_backend
from app.main import app
from app.security import ENC_PREFIX, MASKED_SECRET
import app.sync as sync_module


def test_backend_encryption_at_rest_and_masking():
    save_backend(
        name="ma_banque",
        module="boursorama",
        config_dict={"login": "123456", "password": "super-secret-password", "pin_code": "9876"},
        active=True,
    )

    conn = get_db_connection()
    row = conn.execute("SELECT config FROM backends WHERE name = ?", ("ma_banque",)).fetchone()
    conn.close()

    assert row is not None
    assert row["config"].startswith(ENC_PREFIX)
    assert "super-secret-password" not in row["config"]

    # Internal read keeps secrets for sync
    internal = get_backends(include_secrets=True)
    assert internal[0]["config"]["password"] == "super-secret-password"
    assert internal[0]["config"]["pin_code"] == "9876"

    # API read masks secrets
    with TestClient(app) as client:
        resp = client.get("/api/backends")
        assert resp.status_code == 200
        data = resp.json()
        assert len(data) == 1
        assert data[0]["config"]["login"] == "123456"
        assert data[0]["config"]["password"] == MASKED_SECRET
        assert data[0]["config"]["pin_code"] == MASKED_SECRET


def test_legacy_plaintext_backend_transparent_migration():
    conn = get_db_connection()
    conn.execute(
        "INSERT INTO backends (name, module, config, active) VALUES (?, ?, ?, 1)",
        ("legacy_bank", "cragr", json.dumps({"login": "user1", "password": "old_plain_password"}),),
    )
    conn.commit()
    conn.close()

    backends = get_backends(include_secrets=False)
    assert backends[0]["config"]["password"] == MASKED_SECRET

    # Verify it was transparently re-encrypted in DB
    conn = get_db_connection()
    row = conn.execute("SELECT config FROM backends WHERE name = ?", ("legacy_bank",)).fetchone()
    conn.close()
    assert row["config"].startswith(ENC_PREFIX)
    assert "old_plain_password" not in row["config"]


def test_preserve_existing_secret_on_masked_or_empty_update():
    with TestClient(app) as client:
        r1 = client.post(
            "/api/backends",
            json={
                "name": "banque_a",
                "module": "boursorama",
                "config": {"login": "alice", "password": "initial-password"},
                "active": True,
            },
        )
        assert r1.status_code == 200

        # Update with masked password and then empty password
        for incoming_pw in (MASKED_SECRET, ""):
            r2 = client.post(
                "/api/backends",
                json={
                    "name": "banque_a",
                    "module": "boursorama",
                    "config": {"login": "alice", "password": incoming_pw},
                    "active": False,
                },
            )
            assert r2.status_code == 200

            internal = get_backends(include_secrets=True)
            assert internal[0]["config"]["password"] == "initial-password"
            assert internal[0]["active"] is False


def test_sync_lock_prevents_concurrent_runs(monkeypatch):
    monkeypatch.setattr(sync_module, "run_sync", lambda: True)

    assert sync_module.sync_lock.acquire(blocking=False)
    try:
        assert sync_module.is_sync_in_progress() is True
        # Second concurrent call must return False immediately
        assert sync_module.run_sync_locked() is False
    finally:
        sync_module.sync_lock.release()

    assert sync_module.is_sync_in_progress() is False
    assert sync_module.run_sync_locked() is True


def test_api_smoke_endpoints():
    with TestClient(app) as client:
        for endpoint in ("/api/status", "/api/accounts", "/api/categories", "/api/transactions", "/api/stats"):
            resp = client.get(endpoint)
            assert resp.status_code == 200, f"Unexpected status on {endpoint}: {resp.text}"
