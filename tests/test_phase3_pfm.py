from datetime import datetime
from fastapi.testclient import TestClient

from app.db import (
    create_manual_transaction,
    save_account,
    save_category,
    save_manual_account,
)
from app.main import app


def test_forecast_and_triage_count():
    now = datetime.now()
    month_date = f"{now.year}-{now.month:02d}-05"

    save_manual_account("CHK_1", "Compte Courant", "courant", initial_balance=2000.0)
    save_category("Salaire", "Revenu", monthly_budget=3000.0)
    save_category("Logement / Crédit immobilier", "Dépense fixe", monthly_budget=1000.0)
    save_category("Courses alimentaires", "Dépense variable", monthly_budget=600.0)

    # 1 uncategorized unchecked tx -> should count in triage_count
    create_manual_transaction("CHK_1", month_date, "BOULANGERIE DUPONT", -12.0, category="Divers")

    with TestClient(app) as client:
        r = client.get("/api/stats/forecast")
        assert r.status_code == 200
        data = r.json()
        assert data["current_checking_balance"] == 1988.0
        assert data["expected_income_remaining"] == 3000.0
        assert data["expected_fixed_remaining"] == 1000.0
        assert data["projected_end_of_month_balance"] == 3988.0
        assert data["triage_count"] == 1

        # Filter to_triage=true
        r_triage = client.get("/api/transactions?to_triage=true")
        assert r_triage.status_code == 200
        assert r_triage.json()["total"] == 1


def test_net_worth_history_with_snapshots():
    save_account("ACC_NW_1", "boursorama", "Bourso - Courant", 1500.0, "courant")
    save_account("ACC_NW_2", "boursorama", "Bourso - Livret A", 5000.0, "livret")

    with TestClient(app) as client:
        r = client.get("/api/stats/net-worth-history?months=12")
        assert r.status_code == 200
        pts = r.json()
        assert len(pts) == 12
        assert pts[-1]["net_worth"] == 6500.0
        assert pts[-1]["courant"] == 1500.0
        assert pts[-1]["livret"] == 5000.0


def test_detect_and_apply_internal_transfers():
    save_manual_account("ACC_A", "Courant A", "courant", initial_balance=1000.0)
    save_manual_account("ACC_B", "Livret B", "livret", initial_balance=2000.0)

    create_manual_transaction("ACC_A", "2026-07-10", "VIREMENT VERS LIVRET", -250.0, category="Divers")
    create_manual_transaction("ACC_B", "2026-07-11", "VIREMENT RECU", 250.0, category="Autre")

    with TestClient(app) as client:
        prev = client.post("/api/transactions/detect-transfers", json={"apply": False, "max_days_diff": 3})
        assert prev.status_code == 200
        assert prev.json()["pairs_count"] == 1
        assert prev.json()["updated_count"] == 0

        applied = client.post("/api/transactions/detect-transfers", json={"apply": True, "max_days_diff": 3})
        assert applied.status_code == 200
        assert applied.json()["pairs_count"] == 1
        assert applied.json()["updated_count"] == 2

        txs = client.get("/api/transactions").json()["transactions"]
        assert all(t["type"] == "Transfert" for t in txs)


def test_tags_crud_filter_and_apply_rule():
    save_manual_account("ACC_TAG", "Courant", "courant", initial_balance=500.0)
    tx1 = create_manual_transaction("ACC_TAG", "2026-08-01", "HOTEL MER", -180.0, category="Divers")
    tx2 = create_manual_transaction("ACC_TAG", "2026-08-02", "HOTEL MONTAGNE", -120.0, category="Divers")

    with TestClient(app) as client:
        tag_res = client.post("/api/tags", json={"name": "Vacances2026", "color": "#059669"})
        assert tag_res.status_code == 200
        tag_id = tag_res.json()["id"]

        assign_res = client.put(f"/api/transactions/{tx1}/tags", json={"tag_ids": [tag_id]})
        assert assign_res.status_code == 200

        filtered = client.get(f"/api/transactions?tag_id={tag_id}").json()
        assert filtered["total"] == 1
        assert filtered["transactions"][0]["id"] == tx1
        assert filtered["transactions"][0]["tags"][0]["name"] == "Vacances2026"

        summary = client.get("/api/tags/summary?year=2026").json()
        assert summary[0]["count"] == 1
        assert summary[0]["expenses"] == 180.0

        # Apply rule retroactively
        rule_res = client.post(
            "/api/rules/apply",
            json={"pattern": "HOTEL", "category": "Vacances", "type": "Dépense variable"},
        )
        assert rule_res.status_code == 200
        assert rule_res.json()["updated_count"] == 2

        txs = client.get("/api/transactions").json()["transactions"]
        by_id = {t["id"]: t for t in txs}
        assert by_id[tx1]["category"] == "Vacances"
        assert by_id[tx2]["category"] == "Vacances"
