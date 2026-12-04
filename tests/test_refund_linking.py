from datetime import datetime

from fastapi.testclient import TestClient

from app.database import session_scope
from app.db import create_manual_transaction, save_manual_account
from app.main import app
from app.services import domain_service, pfm_service


def test_refund_link_option_a_multi_month_and_multi_refunds():
    save_manual_account("ACC_REF", "Courant", "courant", initial_balance=1000.0)

    # Consultation payée en Janvier (-60 EUR)
    exp_id = create_manual_transaction(
        "ACC_REF", "2026-01-28", "DR MARTIN", -60.0, category="Santé", tr_type="Dépense variable"
    )
    # Remboursement CPAM (+42 EUR) et Mutuelle (+18 EUR) reçus en Février
    cpam_id = create_manual_transaction("ACC_REF", "2026-02-04", "VIREMENT CPAM", 42.0, category="Autre")
    mut_id = create_manual_transaction("ACC_REF", "2026-02-06", "VIREMENT MUTUELLE", 18.0, category="Autre")

    with TestClient(app) as client:
        # Suggestions doivent inclure DR MARTIN
        cands = client.get(f"/api/transactions/{cpam_id}/refund-candidates").json()
        assert any(c["id"] == exp_id for c in cands)

        # Lier CPAM + Mutuelle à la dépense de Janvier
        r1 = client.put(f"/api/transactions/{cpam_id}/refund-link", json={"expense_id": exp_id})
        assert r1.status_code == 200
        r2 = client.put(f"/api/transactions/{mut_id}/refund-link", json={"expense_id": exp_id})
        assert r2.status_code == 200

        # Option A : Janvier passe à 0 EUR net, Février n'a ni revenu ni dépense Santé
        stats = client.get("/api/stats?year=2026").json()
        jan = stats["monthly_data"]["2026-01"]
        feb = stats["monthly_data"]["2026-02"]
        assert jan["variable"] == 0.0
        assert jan["details"].get("Santé", 0.0) == 0.0
        assert feb["income"] == 0.0
        assert feb["variable"] == 0.0

        # Vérifier les métadonnées dans /api/transactions et /api/transactions/{id}
        txs = {t["id"]: t for t in client.get("/api/transactions").json()["transactions"]}
        assert txs[exp_id]["refunded_amount"] == 60.0
        assert txs[cpam_id]["refund_for_transaction_id"] == exp_id
        assert txs[cpam_id]["refund_for_label"] == "DR MARTIN"

        single_exp = client.get(f"/api/transactions/{exp_id}")
        assert single_exp.status_code == 200
        assert single_exp.json()["refunded_amount"] == 60.0
        assert len(single_exp.json()["linked_refunds"]) == 2
        assert client.get("/api/transactions/NOPE_ID").status_code == 404

        # Dissocier le remboursement Mutuelle -> reste 18 EUR en Janvier, +18 EUR en revenu Février
        r_unlink = client.put(f"/api/transactions/{mut_id}/refund-link", json={"expense_id": None})
        assert r_unlink.status_code == 200

        stats2 = client.get("/api/stats?year=2026").json()
        assert stats2["monthly_data"]["2026-01"]["variable"] == 18.0
        assert stats2["monthly_data"]["2026-02"]["income"] == 18.0


def test_refund_link_validation_errors():
    save_manual_account("ACC_ERR", "Courant", "courant", initial_balance=500.0)
    exp_id = create_manual_transaction("ACC_ERR", "2026-03-01", "ACHAT", -50.0, category="Divers")
    pos_id = create_manual_transaction("ACC_ERR", "2026-03-02", "SALAIRE", 500.0, category="Salaire")

    with TestClient(app) as client:
        # Impossible de lier une dépense comme remboursement
        r_bad1 = client.put(f"/api/transactions/{exp_id}/refund-link", json={"expense_id": exp_id})
        assert r_bad1.status_code == 400

        # Impossible de lier un remboursement vers une opération positive
        r_bad2 = client.put(f"/api/transactions/{pos_id}/refund-link", json={"expense_id": pos_id})
        assert r_bad2.status_code == 400


def test_refund_received_before_debit_bidirectional():
    save_manual_account("ACC_PRE", "Courant", "courant", initial_balance=1000.0)
    with session_scope() as session:
        domain_service.save_category(session, "Courses", "Dépense variable", 200.0)

    # Remboursement reçu AVANT le débit (15 janvier, +50 EUR)
    ref_id = create_manual_transaction(
        "ACC_PRE", "2026-01-15", "REMBOURSEMENT AMI", 50.0, category="Autre"
    )
    # Dépense débitée 49 jours plus tard (5 mars, -120 EUR)
    exp_id = create_manual_transaction(
        "ACC_PRE", "2026-03-05", "SUPERMARCHE", -120.0, category="Courses", tr_type="Dépense variable"
    )

    with TestClient(app) as client:
        # 1. Côté remboursement -> propose la dépense future (49 jours plus tard)
        cands_from_ref = client.get(f"/api/transactions/{ref_id}/refund-candidates").json()
        assert any(c["id"] == exp_id for c in cands_from_ref)

        # 2. Côté dépense -> propose le remboursement reçu avant
        cands_from_exp = client.get(f"/api/transactions/{exp_id}/refund-candidates").json()
        assert any(c["id"] == ref_id for c in cands_from_exp)

        # 3. Associer le remboursement de janvier à la dépense de mars
        r_link = client.put(f"/api/transactions/{ref_id}/refund-link", json={"expense_id": exp_id})
        assert r_link.status_code == 200

        # 4. Stats 2026 : Janvier à 0, Mars à 70 EUR net en Courses
        stats = client.get("/api/stats?year=2026").json()
        jan = stats["monthly_data"]["2026-01"]
        mar = stats["monthly_data"]["2026-03"]
        assert jan["income"] == 0.0
        assert jan["variable"] == 0.0
        assert mar["variable"] == 70.0
        assert mar["details"].get("Courses", 0.0) == 70.0

        # 5. Transactions API : refunded_amount + linked_refunds présents sur la dépense
        txs = {t["id"]: t for t in client.get("/api/transactions").json()["transactions"]}
        assert txs[exp_id]["refunded_amount"] == 50.0
        assert len(txs[exp_id]["linked_refunds"]) == 1
        assert txs[exp_id]["linked_refunds"][0]["id"] == ref_id

    # 6. Forecast : mars inclut le remboursement de janvier (70 net), janvier ne compte pas le remboursement
    with session_scope() as session:
        jan_forecast = pfm_service.get_end_of_month_forecast(
            session, ref_date=datetime(2026, 1, 20)
        )
        mar_forecast = pfm_service.get_end_of_month_forecast(
            session, ref_date=datetime(2026, 3, 20)
        )
        # In March: budget 200 - net 70 (120 - 50) = 130 remaining
        assert mar_forecast["expected_variable_remaining"] == 130.0
        # In January: refund is attributed to March, so budget 200 - 0 = 200 remaining
        assert jan_forecast["expected_variable_remaining"] == 200.0


def test_expense_category_change_syncs_linked_refunds():
    save_manual_account("ACC_SYNC_CAT", "Courant", "courant", initial_balance=500.0)
    exp_id = create_manual_transaction(
        "ACC_SYNC_CAT", "2026-05-10", "PHARMACIE", -30.0, category="Divers", tr_type="Dépense variable"
    )
    ref_id = create_manual_transaction(
        "ACC_SYNC_CAT", "2026-05-14", "CPAM", 20.0, category="Autre"
    )

    with TestClient(app) as client:
        assert client.put(f"/api/transactions/{ref_id}/refund-link", json={"expense_id": exp_id}).status_code == 200
        assert client.put(f"/api/transactions/{exp_id}", json={"category": "Santé"}).status_code == 200

        txs = {t["id"]: t for t in client.get("/api/transactions").json()["transactions"]}
        assert txs[exp_id]["category"] == "Santé"
        assert txs[ref_id]["category"] == "Santé"
        assert txs[ref_id]["type"] == "Dépense variable"
