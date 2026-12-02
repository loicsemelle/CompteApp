from fastapi.testclient import TestClient

from app.db import create_manual_transaction, save_manual_account
from app.main import app


def test_backup_export_and_restore():
    save_manual_account("BK_ACC", "Compte Backup", "courant", initial_balance=750.0)
    create_manual_transaction("BK_ACC", "2026-09-01", "OPERATION IMPORTANTE", -50.0, category="Divers")

    with TestClient(app) as client:
        # 1. Export database snapshot
        exp = client.get("/api/backup/export")
        assert exp.status_code == 200
        backup_bytes = exp.content
        assert backup_bytes.startswith(b"SQLite format 3\x00")

        # 2. Reject invalid file
        bad = client.post(
            "/api/backup/restore",
            files={"file": ("not_a_db.txt", b"invalid content", "application/octet-stream")},
        )
        assert bad.status_code == 400

        # 3. Mutate DB (add another transaction)
        create_manual_transaction("BK_ACC", "2026-09-02", "APRES BACKUP", -100.0, category="Divers")
        txs_before = client.get("/api/transactions").json()
        assert txs_before["total"] == 2

        # 4. Restore from exported snapshot
        res = client.post(
            "/api/backup/restore",
            files={"file": ("backup.db", backup_bytes, "application/octet-stream")},
        )
        assert res.status_code == 200

        txs_after = client.get("/api/transactions").json()
        assert txs_after["total"] == 1
        assert txs_after["transactions"][0]["label"] == "OPERATION IMPORTANTE"
