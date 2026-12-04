from fastapi.testclient import TestClient

from app.auth import generate_totp, hash_password, rate_limiter
from app.main import app


def test_auth_disabled_by_default_and_security_headers_present():
    with TestClient(app) as client:
        st = client.get("/api/auth/status")
        assert st.status_code == 200
        assert st.json() == {
            "auth_enabled": False,
            "authenticated": True,
            "totp_enabled": False,
        }
        assert st.headers["X-Content-Type-Options"] == "nosniff"
        assert st.headers["X-Frame-Options"] == "DENY"
        assert st.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"


def test_auth_protection_login_and_logout(monkeypatch):
    rate_limiter.reset_all()
    monkeypatch.setenv("APP_AUTH_PASSWORD_HASH", hash_password("MonMotDePasseFort!"))

    with TestClient(app) as client:
        # Unauthenticated API calls are blocked
        assert client.get("/api/stats").status_code == 401
        assert client.get("/api/transactions").status_code == 401

        st = client.get("/api/auth/status").json()
        assert st["auth_enabled"] is True
        assert st["authenticated"] is False

        # Wrong password -> 401
        bad = client.post("/api/auth/login", json={"password": "wrong"})
        assert bad.status_code == 401

        # Correct password -> 200 + session cookie
        ok = client.post("/api/auth/login", json={"password": "MonMotDePasseFort!"})
        assert ok.status_code == 200
        assert client.get("/api/stats").status_code == 200

        # Logout clears access
        client.post("/api/auth/logout")
        assert client.get("/api/stats").status_code == 401


def test_auth_totp_2fa_and_rate_limiting(monkeypatch):
    rate_limiter.reset_all()
    totp_secret = "JBSWY3DPEHPK3PXP"
    monkeypatch.setenv("APP_AUTH_PASSWORD", "Secret123")
    monkeypatch.setenv("APP_TOTP_SECRET", totp_secret)

    with TestClient(app) as client:
        st = client.get("/api/auth/status").json()
        assert st["totp_enabled"] is True

        # Wrong TOTP
        bad = client.post("/api/auth/login", json={"password": "Secret123", "totp_code": "000000"})
        assert bad.status_code == 401

        # Valid TOTP
        valid_code = generate_totp(totp_secret)
        ok = client.post("/api/auth/login", json={"password": "Secret123", "totp_code": valid_code})
        assert ok.status_code == 200
        assert client.get("/api/accounts").status_code == 200

        # Rate limiting after 5 consecutive failures
        client.post("/api/auth/logout")
        for _ in range(5):
            resp = client.post("/api/auth/login", json={"password": "bad"})
            assert resp.status_code == 401

        blocked = client.post("/api/auth/login", json={"password": "Secret123", "totp_code": valid_code})
        assert blocked.status_code == 429
        assert "Retry-After" in blocked.headers


def test_readonly_api_key_allows_safe_get_only(monkeypatch):
    monkeypatch.setenv("APP_AUTH_PASSWORD", "Secret123")
    monkeypatch.setenv("APP_READONLY_API_KEY", "ro-secret-token-123")

    with TestClient(app) as client:
        assert client.get("/api/stats").status_code == 401
        assert client.get("/api/stats", headers={"X-API-Key": "wrong"}).status_code == 401

        headers = {"X-API-Key": "ro-secret-token-123"}
        assert client.get("/api/stats", headers=headers).status_code == 200
        assert client.get("/api/transactions", headers=headers).status_code == 200

        # Write methods and sensitive endpoints stay blocked
        assert (
            client.post(
                "/api/categories",
                json={"name": "Test", "type": "Dépense variable", "monthly_budget": 10},
                headers=headers,
            ).status_code
            == 401
        )
        assert client.get("/api/backends", headers=headers).status_code == 401
        assert client.get("/api/backup/export", headers=headers).status_code == 401
