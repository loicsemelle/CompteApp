import base64
import hashlib
import hmac
import json
import struct
import threading
import time
from collections import defaultdict
from typing import Dict, List, Optional

from cryptography.fernet import InvalidToken

from app.config import get_settings
from app.security import get_fernet

SESSION_COOKIE_NAME = "compteapp_session"


def is_auth_enabled() -> bool:
    s = get_settings()
    return bool((s.app_auth_password or "").strip() or (s.app_auth_password_hash or "").strip())


def is_totp_enabled() -> bool:
    s = get_settings()
    return bool((s.app_totp_secret or "").strip())


def hash_password(password: str, iterations: int = 200_000) -> str:
    """Hash a password using PBKDF2-HMAC-SHA256."""
    import os

    salt = os.urandom(16).hex()
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations)
    return f"pbkdf2_sha256${iterations}${salt}${dk.hex()}"


def verify_password(plain_password: str) -> bool:
    s = get_settings()
    if not plain_password:
        return False

    pw_hash = (s.app_auth_password_hash or "").strip()
    if pw_hash:
        try:
            parts = pw_hash.split("$")
            if len(parts) == 4 and parts[0] == "pbkdf2_sha256":
                iterations = int(parts[1])
                salt = parts[2]
                expected_hex = parts[3]
                dk = hashlib.pbkdf2_hmac(
                    "sha256",
                    plain_password.encode("utf-8"),
                    salt.encode("utf-8"),
                    iterations,
                )
                return hmac.compare_digest(dk.hex(), expected_hex)
        except Exception:
            return False

    raw_pw = (s.app_auth_password or "").strip()
    if raw_pw:
        return hmac.compare_digest(plain_password, raw_pw)

    return False


def generate_totp(secret: str, for_time: Optional[float] = None, interval: int = 30) -> str:
    """Generate a 6-digit RFC 6238 TOTP code from a Base32 secret."""
    clean_secret = secret.strip().replace(" ", "").upper()
    pad = "=" * ((8 - len(clean_secret) % 8) % 8)
    key = base64.b32decode(clean_secret + pad, casefold=True)
    counter = int((for_time if for_time is not None else time.time()) // interval)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF) % 1_000_000
    return f"{code_int:06d}"


def verify_totp(code: str, secret: Optional[str] = None, window: int = 1) -> bool:
    """Verify a 6-digit TOTP code with ±window time steps."""
    sec = (secret if secret is not None else (get_settings().app_totp_secret or "")).strip()
    if not sec:
        return True
    clean_code = (code or "").strip().replace(" ", "")
    if not clean_code.isdigit() or len(clean_code) != 6:
        return False

    now = time.time()
    for step in range(-window, window + 1):
        candidate = generate_totp(sec, for_time=now + step * 30)
        if hmac.compare_digest(clean_code, candidate):
            return True
    return False


def create_session_token() -> str:
    s = get_settings()
    ttl_seconds = max(1, s.session_ttl_hours) * 3600
    payload = json.dumps({"exp": int(time.time()) + ttl_seconds}).encode("utf-8")
    return get_fernet().encrypt(payload).decode("utf-8")


def verify_session_token(token: Optional[str]) -> bool:
    if not token:
        return False
    try:
        decrypted = get_fernet().decrypt(token.encode("utf-8")).decode("utf-8")
        data = json.loads(decrypted)
        return int(data.get("exp", 0)) > int(time.time())
    except (InvalidToken, ValueError, TypeError, json.JSONDecodeError):
        return False


class LoginRateLimiter:
    """Thread-safe sliding-window rate limiter per client IP."""

    def __init__(self, max_attempts: int = 5, window_seconds: int = 900):
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._failures: Dict[str, List[float]] = defaultdict(list)
        self._lock = threading.Lock()

    def _prune(self, ip: str, now: float) -> None:
        cutoff = now - self.window_seconds
        self._failures[ip] = [t for t in self._failures[ip] if t > cutoff]

    def is_blocked(self, ip: str) -> tuple[bool, int]:
        now = time.time()
        with self._lock:
            self._prune(ip, now)
            attempts = self._failures[ip]
            if len(attempts) >= self.max_attempts:
                retry_after = max(1, int(attempts[0] + self.window_seconds - now))
                return True, retry_after
            return False, 0

    def record_failure(self, ip: str) -> None:
        now = time.time()
        with self._lock:
            self._prune(ip, now)
            self._failures[ip].append(now)

    def reset(self, ip: str) -> None:
        with self._lock:
            self._failures.pop(ip, None)

    def reset_all(self) -> None:
        with self._lock:
            self._failures.clear()


def verify_readonly_api_key(provided_key: Optional[str]) -> bool:
    expected = (get_settings().app_readonly_api_key or "").strip()
    if not expected or not provided_key:
        return False
    return hmac.compare_digest(provided_key.strip(), expected)


rate_limiter = LoginRateLimiter(max_attempts=5, window_seconds=900)
