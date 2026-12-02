from contextlib import contextmanager
import os
import threading
from typing import Dict, Generator

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.config import get_settings

_engines_lock = threading.Lock()
_engines: Dict[str, Engine] = {}


def _attach_sqlite_pragmas(engine: Engine) -> None:
    @event.listens_for(engine, "connect")
    def set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys = ON;")
        cursor.execute("PRAGMA journal_mode = WAL;")
        cursor.execute("PRAGMA busy_timeout = 5000;")
        cursor.close()


def get_database_url(db_path: str | None = None) -> str:
    path = db_path or get_settings().database_path
    abs_path = os.path.abspath(path)
    return f"sqlite:///{abs_path}"


def get_engine(db_path: str | None = None) -> Engine:
    path = os.path.abspath(db_path or get_settings().database_path)
    db_dir = os.path.dirname(path)
    if db_dir and not os.path.exists(db_dir):
        os.makedirs(db_dir, exist_ok=True)

    with _engines_lock:
        if path not in _engines:
            engine = create_engine(
                f"sqlite:///{path}",
                connect_args={"check_same_thread": False},
                future=True,
            )
            _attach_sqlite_pragmas(engine)
            _engines[path] = engine
        return _engines[path]


def get_session_local(db_path: str | None = None) -> sessionmaker[Session]:
    engine = get_engine(db_path)
    return sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


@contextmanager
def session_scope(db_path: str | None = None) -> Generator[Session, None, None]:
    """Provide a transactional scope around a series of operations."""
    SessionLocal = get_session_local(db_path)
    session = SessionLocal()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a SQLAlchemy Session."""
    SessionLocal = get_session_local()
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def dispose_engines() -> None:
    """Dispose all cached SQLAlchemy engines (useful for cleanup)."""
    with _engines_lock:
        for engine in _engines.values():
            engine.dispose()
        _engines.clear()


def run_migrations(db_path: str | None = None) -> None:
    """Run Alembic migrations up to 'head' for the configured database."""
    project_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    alembic_ini = os.path.join(project_root, "alembic.ini")
    cfg = Config(alembic_ini)
    cfg.set_main_option("script_location", os.path.join(project_root, "alembic"))
    cfg.set_main_option("sqlalchemy.url", get_database_url(db_path))

    # Ensure parent dir exists before Alembic connects
    path = os.path.abspath(db_path or get_settings().database_path)
    db_dir = os.path.dirname(path)
    if db_dir and not os.path.exists(db_dir):
        os.makedirs(db_dir, exist_ok=True)

    command.upgrade(cfg, "head")
