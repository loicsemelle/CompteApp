from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel

from app.auth import (
    SESSION_COOKIE_NAME,
    create_session_token,
    is_auth_enabled,
    is_totp_enabled,
    rate_limiter,
    verify_password,
    verify_session_token,
    verify_totp,
)
from app.config import get_settings

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginPayload(BaseModel):
    password: str
    totp_code: str = ""


def _client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _is_https_request(request: Request) -> bool:
    proto = request.headers.get("x-forwarded-proto", "")
    if proto:
        return proto.split(",")[0].strip().lower() == "https"
    return request.url.scheme == "https"


@router.get("/status")
def auth_status(request: Request):
    enabled = is_auth_enabled()
    if not enabled:
        return {
            "auth_enabled": False,
            "authenticated": True,
            "totp_enabled": False,
        }
    token = request.cookies.get(SESSION_COOKIE_NAME)
    return {
        "auth_enabled": True,
        "authenticated": verify_session_token(token),
        "totp_enabled": is_totp_enabled(),
    }


@router.post("/login")
def login(payload: LoginPayload, request: Request, response: Response):
    if not is_auth_enabled():
        return {"status": "success", "message": "Authentification désactivée."}

    ip = _client_ip(request)
    blocked, retry_after = rate_limiter.is_blocked(ip)
    if blocked:
        raise HTTPException(
            status_code=429,
            detail=f"Trop de tentatives échouées. Réessayez dans {retry_after}s.",
            headers={"Retry-After": str(retry_after)},
        )

    if not verify_password(payload.password):
        rate_limiter.record_failure(ip)
        raise HTTPException(status_code=401, detail="Mot de passe incorrect.")

    if is_totp_enabled() and not verify_totp(payload.totp_code):
        rate_limiter.record_failure(ip)
        raise HTTPException(status_code=401, detail="Code 2FA invalide.")

    rate_limiter.reset(ip)
    token = create_session_token()
    max_age = max(1, get_settings().session_ttl_hours) * 3600

    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=max_age,
        httponly=True,
        samesite="lax",
        secure=_is_https_request(request),
        path="/",
    )
    return {"status": "success", "message": "Connexion réussie."}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
    return {"status": "success", "message": "Déconnecté."}
