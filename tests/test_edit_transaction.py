from fastapi.testclient import TestClient

from app.database import session_scope
from app.db import create_manual_transaction, save_manual_account
from app.main import app
from app.models import Account
from app.services import domain_service


def test_edit_transaction_fields_and_manual_balance_reconciliation():
    save_manual_account("ACC_M1", "Manuel 1", "courant", initial_balance=1000.0)
    save_manual_account("ACC_M2", "Manuel 2", "courant", initial_balance=500.0)
    with session_scope() as session:
        domain_service.save_category(session, "Courses", "Dépense variable", 300.0)
        domain_service.save_category(session, "Loisirs", "Dépense variable", 150.0)

    # Create transaction on ACC_M1 (-40 -> balance becomes 960)
    tx_id = create_manual_transaction(
        "ACC_M1", "2026-04-10", "ANCIEN LIBELLE", -40.0, category="Courses", tr_type="Dépense variable"
    )

    with TestClient(app) as client:
        # 1. Edit label, date, amount, category, note, decalage on same account (-40 -> -75 => balance 960 - 35 = 925)
        res = client.put(
            f"/api/transactions/{tx_id}",
            json={
                "label": "NOUVEAU LIBELLE",
                "date": "2026-04-12",
                "amount": -75.0,
                "category": "Loisirs",
                "note": "Modifiée",
                "decalage": True,
            },
        )
        assert res.status_code == 200

        txs = {t["id"]: t for t in client.get("/api/transactions").json()["transactions"]}
        tx = txs[tx_id]
        assert tx["label"] == "NOUVEAU LIBELLE"
        assert tx["date"] == "2026-04-12"
        assert tx["amount"] == -75.0
        assert tx["category"] == "Loisirs"
        assert tx["note"] == "Modifiée"
        assert tx["decalage"] == 1

        with session_scope() as session:
            assert session.get(Account, "ACC_M1").balance == 925.0

        # 2. Move transaction from ACC_M1 to ACC_M2 (ACC_M1 +75 -> 1000, ACC_M2 -75 -> 425)
        res_move = client.put(
            f"/api/transactions/{tx_id}",
            json={"account_id": "ACC_M2"},
        )
        assert res_move.status_code == 200

        with session_scope() as session:
            assert session.get(Account, "ACC_M1").balance == 1000.0
            assert session.get(Account, "ACC_M2").balance == 425.0


def test_edit_transaction_validation_errors():
    save_manual_account("ACC_VAL", "Manuel Val", "courant", initial_balance=200.0)
    tx_id = create_manual_transaction(
        "ACC_VAL", "2026-04-10", "TEST", -20.0, category="Divers"
    )

    with TestClient(app) as client:
        # Empty label -> 400
        assert client.put(f"/api/transactions/{tx_id}", json={"label": "   "}).status_code == 400
        # Invalid date -> 400
        assert client.put(f"/api/transactions/{tx_id}", json={"date": "10/04/2026"}).status_code == 400
        # Nonexistent account -> 400
        assert client.put(f"/api/transactions/{tx_id}", json={"account_id": "NOPE"}).status_code == 400
        # Nonexistent transaction -> 404
        assert client.put("/api/transactions/NOPE_TX", json={"label": "OK"}).status_code == 404
