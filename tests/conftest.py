import pytest
from cryptography.fernet import Fernet

from app.database import dispose_engines
from app.db import init_db


@pytest.fixture(autouse=True)
def isolated_db(tmp_path, monkeypatch):
    """Isolate every test from the real SQLite database and provide an ephemeral Fernet key."""
    test_db = tmp_path / "test_config.db"
    monkeypatch.setenv("DATABASE_PATH", str(test_db))
    monkeypatch.setenv("APP_SECRET_KEY", Fernet.generate_key().decode("utf-8"))
    init_db()
    yield test_db
    dispose_engines()
