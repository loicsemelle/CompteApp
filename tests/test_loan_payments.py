from fastapi.testclient import TestClient

from app.database import session_scope
from app.db import create_manual_transaction, save_manual_account
from app.main import app
from app.services import domain_service


def test_loan_payment_auto_match_and_manual_link():
    save_manual_account("ACC_LOAN_PAY", "Courant", "courant", initial_balance=5000.0)

    with session_scope() as session:
        domain_service.save_loan(
            session,
            name="Prêt Immo Test",
            amount=90000.0,
            rate=1.1,
            duration_months=12,
            start_date="2025-11-04",
            monthly_payment=568.52,
            insurance=0.0,
            account_id=None,
        )

    tx1 = create_manual_transaction(
        "ACC_LOAN_PAY", "2025-12-05", "ECHEANCE PRET", -568.52, category="Divers"
    )
    tx2 = create_manual_transaction(
        "ACC_LOAN_PAY", "2026-01-05", "ECHEANCE PRET", -568.52, category="Divers"
    )
    tx_other = create_manual_transaction(
        "ACC_LOAN_PAY", "2026-02-05", "COURSES", -50.0, category="Divers"
    )
    tx_pos = create_manual_transaction(
        "ACC_LOAN_PAY", "2026-02-06", "VIREMENT", 568.52, category="Autre"
    )

    with TestClient(app) as client:
        loans = client.get("/api/loans").json()
        loan_id = next(l["id"] for l in loans if l["name"] == "Prêt Immo Test")

        # 1. Auto-match matches installments #1 and #2, skips unrelated -50
        res_auto = client.post(f"/api/loans/{loan_id}/auto-match-payments")
        assert res_auto.status_code == 200
        body = res_auto.json()
        assert body["matched_count"] == 2

        links = client.get(f"/api/loans/{loan_id}/payments").json()
        assert len(links) == 2
        assert {l["month_index"]: l["transaction_id"] for l in links} == {1: tx1, 2: tx2}

        # 2. Candidates for installment #3 (2026-02-04) include tx_other
        cands = client.get(
            f"/api/loans/{loan_id}/payment-candidates",
            params={"month_index": 3, "target_date": "2026-02-04"},
        ).json()
        assert any(c["id"] == tx_other for c in cands)

        # 3. Manual link & unlink on installment #3
        r_link = client.put(
            f"/api/loans/{loan_id}/payments/3", json={"transaction_id": tx_other}
        )
        assert r_link.status_code == 200
        links_after = client.get(f"/api/loans/{loan_id}/payments").json()
        assert len(links_after) == 3

        r_unlink = client.put(
            f"/api/loans/{loan_id}/payments/3", json={"transaction_id": None}
        )
        assert r_unlink.status_code == 200
        assert len(client.get(f"/api/loans/{loan_id}/payments").json()) == 2

        # 4. Reject positive transaction
        r_bad = client.put(
            f"/api/loans/{loan_id}/payments/3", json={"transaction_id": tx_pos}
        )
        assert r_bad.status_code == 400
