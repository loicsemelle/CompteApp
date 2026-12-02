import os
import shutil
import sqlite3
from fastapi.testclient import TestClient
from sqlalchemy import inspect, text

from app.database import dispose_engines, get_engine, run_migrations
from app.db import (
    create_manual_transaction,
    delete_transaction,
    get_accounts,
    get_loans,
    rename_category_in_db,
    save_manual_account,
    save_monthly_budget,
    save_rule,
    split_transaction,
)
from app.main import app


def test_sqlite_pragmas_and_no_hardcoded_personal_loan():
    engine = get_engine()
    with engine.connect() as conn:
        fk = conn.execute(text("PRAGMA foreign_keys;")).scalar()
        jm = conn.execute(text("PRAGMA journal_mode;")).scalar()
        assert fk == 1
        assert str(jm).lower() == "wal"

    loans = get_loans()
    assert loans == []


def test_delete_split_transaction_restores_full_manual_account_balance():
    save_manual_account("MAN_1", "Caisse", "courant", initial_balance=500.0)
    tx_id = create_manual_transaction(
        account_id="MAN_1",
        date="2026-05-10",
        label="Achat multiple",
        amount=-100.0,
        category="Courses alimentaires",
    )
    split_transaction(
        tx_id,
        [
            {"amount": -60.0, "category": "Courses alimentaires", "note": "Part 1"},
            {"amount": -40.0, "category": "Transports", "note": "Part 2"},
        ],
    )

    acc_before = [a for a in get_accounts() if a["id"] == "MAN_1"][0]
    assert acc_before["balance"] == 400.0

    delete_transaction(tx_id)
    acc_after = [a for a in get_accounts() if a["id"] == "MAN_1"][0]
    assert acc_after["balance"] == 500.0


def test_stats_refund_reduces_net_category_expense():
    save_manual_account("ACC_STATS", "Courant", "courant", initial_balance=1000.0)
    create_manual_transaction(
        account_id="ACC_STATS",
        date="2026-06-05",
        label="Achat veste",
        amount=-80.0,
        category="Habillement",
        tr_type="Dépense variable",
    )
    create_manual_transaction(
        account_id="ACC_STATS",
        date="2026-06-12",
        label="Remboursement veste",
        amount=30.0,
        category="Habillement",
        tr_type="Dépense variable",
    )

    with TestClient(app) as client:
        resp = client.get("/api/stats?year=2026")
        assert resp.status_code == 200
        m_data = resp.json()["monthly_data"]["2026-06"]
        assert m_data["variable"] == 50.0
        assert m_data["details"]["Habillement"] == 50.0


def test_rename_category_with_foreign_keys_enabled():
    save_manual_account("ACC_REN", "Courant", "courant", initial_balance=100.0)
    tx_id = create_manual_transaction(
        account_id="ACC_REN",
        date="2026-06-01",
        label="Boulangerie",
        amount=-5.0,
        category="Restaurant",
    )
    save_rule("BOULANGERIE_TEST", "Restaurant", "Dépense variable")
    save_monthly_budget("Restaurant", "2026-06", 150.0)

    rename_category_in_db("Restaurant", "Restauration")

    with TestClient(app) as client:
        txs = client.get("/api/transactions").json()["transactions"]
        matching = [t for t in txs if t["id"] == tx_id]
        assert matching[0]["category"] == "Restauration"

        rules = client.get("/api/rules").json()
        assert any(r["pattern"] == "BOULANGERIE_TEST" and r["category"] == "Restauration" for r in rules)


def test_alembic_migration_on_real_db_copy(tmp_path, monkeypatch):
    real_db = os.path.abspath(os.path.join("data", "db", "config.db"))
    if not os.path.exists(real_db):
        return

    copy_db = tmp_path / "config_copy.db"
    shutil.copy2(real_db, copy_db)

    # Read original counts before migration
    orig_conn = sqlite3.connect(real_db)
    orig_accounts = orig_conn.execute("SELECT COUNT(*) FROM accounts").fetchone()[0]
    orig_txs = orig_conn.execute("SELECT COUNT(*) FROM transactions").fetchone()[0]
    orig_conn.close()

    monkeypatch.setenv("DATABASE_PATH", str(copy_db))
    run_migrations(str(copy_db))

    engine = get_engine(str(copy_db))
    insp = inspect(engine)
    tx_cols = {c["name"] for c in insp.get_columns("transactions")}
    tx_indexes = {i["name"] for i in insp.get_indexes("transactions")}

    assert "parent_transaction_id" in tx_cols
    assert "ix_transactions_account_date" in tx_indexes
    assert "ix_transactions_category" in tx_indexes

    with engine.connect() as conn:
        new_accounts = conn.execute(text("SELECT COUNT(*) FROM accounts")).scalar()
        new_txs = conn.execute(text("SELECT COUNT(*) FROM transactions")).scalar()
        assert new_accounts == orig_accounts
        assert new_txs == orig_txs

    dispose_engines()
