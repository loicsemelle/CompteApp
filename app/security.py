import json
import logging
import os
from typing import Any, Dict, Tuple

from cryptography.fernet import Fernet, InvalidToken

from app.config import get_settings

logger = logging.getLogger("app.security")

MASKED_SECRET = "********"
ENC_PREFIX = "enc:"
SENSITIVE_KEY_TOKENS = ("password", "secret", "token", "code", "pin", "passphrase", "key")


def is_sensitive_key(key: str) -> bool:
    """Return True if a config key name likely holds a secret value."""
    key_lower = key.lower()
    return any(tok in key_lower for tok in SENSITIVE_KEY_TOKENS)


def get_fernet() -> Fernet:
    """Resolve the Fernet cipher from APP_SECRET_KEY or a persisted key file."""
    settings = get_settings()
    raw_key = (settings.app_secret_key or "").strip()

    if raw_key:
        return Fernet(raw_key.encode("utf-8"))

    db_dir = os.path.dirname(settings.database_path) or "."
    os.makedirs(db_dir, exist_ok=True)
    key_file = os.path.join(db_dir, ".secret.key")

    if os.path.exists(key_file):
        with open(key_file, "r", encoding="utf-8") as f:
            file_key = f.read().strip()
        if file_key:
            logger.warning(
                "APP_SECRET_KEY is not set; using persisted local key at %s.",
                key_file,
            )
            return Fernet(file_key.encode("utf-8"))

    generated = Fernet.generate_key().decode("utf-8")
    with open(key_file, "w", encoding="utf-8") as f:
        f.write(generated)
    try:
        os.chmod(key_file, 0o600)
    except OSError:
        pass

    logger.warning(
        "APP_SECRET_KEY is not set; generated and persisted a new key at %s. "
        "Set APP_SECRET_KEY in production.",
        key_file,
    )
    return Fernet(generated.encode("utf-8"))


def encrypt_config(config_dict: Dict[str, Any]) -> str:
    """Encrypt a backend configuration dictionary into an 'enc:' prefixed token."""
    payload = json.dumps(config_dict).encode("utf-8")
    token = get_fernet().encrypt(payload).decode("utf-8")
    return f"{ENC_PREFIX}{token}"


def decrypt_config(raw: str) -> Tuple[Dict[str, Any], bool]:
    """Decrypt a backend configuration string.

    Returns (config_dict, needs_migration). Legacy plaintext JSON returns
    needs_migration=True so callers can transparently re-encrypt it at rest.
    """
    if not raw:
        return {}, False

    if raw.startswith(ENC_PREFIX):
        token = raw[len(ENC_PREFIX):].encode("utf-8")
        try:
            decrypted = get_fernet().decrypt(token).decode("utf-8")
            return json.loads(decrypted), False
        except InvalidToken as exc:
            raise ValueError("Unable to decrypt backend configuration with current secret key.") from exc

    return json.loads(raw), True


def mask_config(config_dict: Dict[str, Any]) -> Dict[str, Any]:
    """Return a copy of config_dict with non-empty sensitive values masked."""
    masked: Dict[str, Any] = {}
    for k, v in config_dict.items():
        if is_sensitive_key(k) and v not in (None, ""):
            masked[k] = MASKED_SECRET
        else:
            masked[k] = v
    return masked


def merge_config_secrets(
    new_config: Dict[str, Any],
    existing_config: Dict[str, Any],
) -> Dict[str, Any]:
    """Preserve existing secrets when incoming sensitive fields are masked or empty."""
    merged = dict(new_config)
    for k, v in new_config.items():
        if is_sensitive_key(k) and v in (MASKED_SECRET, "", None):
            if k in existing_config and existing_config[k] not in (None, ""):
                merged[k] = existing_config[k]
    return merged
