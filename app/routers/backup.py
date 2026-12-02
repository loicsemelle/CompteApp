from datetime import datetime
import os
import shutil
import sqlite3
import tempfile

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from app.config import get_settings
from app.database import dispose_engines
from app.db import init_db

router = APIRouter(prefix="/api/backup", tags=["backup"])

SQLITE_HEADER = b"SQLite format 3\x00"
REQUIRED_TABLES = {"accounts", "transactions", "categories"}


def _cleanup_file(path: str) -> None:
    try:
        if os.path.exists(path):
            os.unlink(path)
    except OSError:
        pass


@router.get("/export")
def export_database():
    db_path = get_settings().database_path
    if not os.path.exists(db_path):
        raise HTTPException(status_code=404, detail="Base de données introuvable.")

    fd, tmp_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)

    src_conn = None
    dst_conn = None
    try:
        src_conn = sqlite3.connect(db_path)
        dst_conn = sqlite3.connect(tmp_path)
        src_conn.backup(dst_conn)
    finally:
        if dst_conn is not None:
            dst_conn.close()
        if src_conn is not None:
            src_conn.close()

    ts = datetime.now().strftime("%Y%m%d-%H%M%S")
    return FileResponse(
        path=tmp_path,
        filename=f"compteapp-backup-{ts}.db",
        media_type="application/octet-stream",
        background=BackgroundTask(_cleanup_file, tmp_path),
    )


@router.post("/restore")
async def restore_database(file: UploadFile = File(...)):
    content = await file.read()
    if len(content) < 100 or not content.startswith(SQLITE_HEADER):
        raise HTTPException(status_code=400, detail="Le fichier fourni n'est pas une base SQLite valide.")

    fd, tmp_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    try:
        with open(tmp_path, "wb") as f:
            f.write(content)

        # Validate SQLite integrity and schema
        check_conn = None
        try:
            check_conn = sqlite3.connect(tmp_path)
            integrity = check_conn.execute("PRAGMA integrity_check;").fetchone()
            if not integrity or integrity[0] != "ok":
                raise HTTPException(status_code=400, detail="Intégrité SQLite invalide.")

            tables = {
                row[0]
                for row in check_conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table';"
                ).fetchall()
            }
            if not REQUIRED_TABLES.issubset(tables):
                raise HTTPException(
                    status_code=400,
                    detail="Base SQLite incompatible (tables CompteApp manquantes).",
                )
        except sqlite3.DatabaseError as exc:
            raise HTTPException(status_code=400, detail=f"Fichier SQLite corrompu : {exc}") from exc
        finally:
            if check_conn is not None:
                check_conn.close()

        db_path = get_settings().database_path
        db_dir = os.path.dirname(db_path)
        if db_dir and not os.path.exists(db_dir):
            os.makedirs(db_dir, exist_ok=True)

        dispose_engines()

        if os.path.exists(db_path):
            shutil.copy2(db_path, f"{db_path}.pre-restore.bak")

        for suffix in ("-wal", "-shm"):
            sidecar = f"{db_path}{suffix}"
            if os.path.exists(sidecar):
                os.unlink(sidecar)

        shutil.copy2(tmp_path, db_path)
        init_db()
        return {
            "status": "success",
            "message": "Base de données restaurée et migrée avec succès.",
        }
    finally:
        _cleanup_file(tmp_path)
