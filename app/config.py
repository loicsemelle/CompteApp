from typing import Optional
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application configuration loaded from environment variables."""

    database_path: str = "data/db/config.db"
    woob_workdir: str = "/data/woob"
    woob_datadir: str = "/data/woob"
    app_secret_key: Optional[str] = None
    app_auth_password: Optional[str] = None
    app_auth_password_hash: Optional[str] = None
    app_totp_secret: Optional[str] = None
    app_readonly_api_key: Optional[str] = None
    session_ttl_hours: int = 168
    host: str = "0.0.0.0"
    port: int = 8000

    model_config = SettingsConfigDict(
        env_prefix="",
        case_sensitive=False,
        extra="ignore",
    )


def get_settings() -> Settings:
    """Return a fresh Settings instance reflecting current environment variables."""
    return Settings()
