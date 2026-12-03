import calendar
from datetime import datetime
from decimal import Decimal
from typing import Any, Dict, Optional

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    Account,
    Category,
    LoanDetail,
    MonthlyBudget,
    MonthlySavingsRate,
    SavingsRate,
    Transaction,
)

MONTH_NAMES_FR = [
    "Janvier",
    "Février",
    "Mars",
    "Avril",
    "Mai",
    "Juin",
    "Juillet",
    "Août",
    "Septembre",
    "Octobre",
    "Novembre",
    "Décembre",
]


def get_financial_stats(session: Session, year: Optional[int] = None) -> Dict[str, Any]:
    if year is None:
        year = datetime.now().year

    accounts = [
        {
            "id": a.id,
            "backend_name": a.backend_name,
            "label": a.label,
            "balance": a.balance,
            "type": a.type,
            "last_sync": a.last_sync,
            "include_in_budget_and_list": a.include_in_budget_and_list,
            "rate": a.rate,
        }
        for a in session.scalars(select(Account)).all()
    ]

    categories = [
        {"name": c.name, "type": c.type, "monthly_budget": c.monthly_budget}
        for c in session.scalars(select(Category)).all()
    ]

    specific_budgets: Dict[tuple[str, str], float] = {}
    for mb in session.scalars(
        select(MonthlyBudget).where(MonthlyBudget.month.like(f"{year}-%"))
    ).all():
        specific_budgets[(mb.category_name, mb.month)] = mb.budget

    # 3. Transactions for the year (wide window for decalage + cross-year Option A refund links)
    tx_rows = session.execute(
        select(
            Transaction.id,
            Transaction.date,
            Transaction.amount,
            Transaction.type,
            Transaction.category,
            Transaction.decalage,
            Transaction.checked,
            Transaction.refund_for_transaction_id,
        )
        .join(Account, Transaction.account_id == Account.id)
        .where(
            Transaction.date >= f"{year - 1}-10-01",
            Transaction.date <= f"{year + 1}-03-31",
            Account.include_in_budget_and_list == 1,
        )
    ).all()

    tx_by_id = {t.id: t for t in tx_rows}
    missing_parent_ids = {
        t.refund_for_transaction_id
        for t in tx_rows
        if t.refund_for_transaction_id and t.refund_for_transaction_id not in tx_by_id
    }
    if missing_parent_ids:
        for p in session.execute(
            select(
                Transaction.id,
                Transaction.date,
                Transaction.amount,
                Transaction.type,
                Transaction.category,
                Transaction.decalage,
                Transaction.checked,
                Transaction.refund_for_transaction_id,
            ).where(Transaction.id.in_(missing_parent_ids))
        ).all():
            tx_by_id[p.id] = p

    months = [f"{year}-{m:02d}" for m in range(1, 13)]
    monthly_acc: Dict[str, Dict[str, Any]] = {}
    for m in months:
        monthly_acc[m] = {
            "income": Decimal("0"),
            "fixed": Decimal("0"),
            "variable": Decimal("0"),
            "savings": Decimal("0"),
            "details": {},
            "budgets": {
                c["name"]: specific_budgets.get((c["name"], m), c["monthly_budget"])
                for c in categories
            },
        }

    for t in tx_rows:
        # Option A: if linked as a refund, attribute to the original expense's month, type & category
        eff = tx_by_id.get(t.refund_for_transaction_id) if t.refund_for_transaction_id else t
        if eff is None:
            eff = t

        try:
            dt = datetime.strptime(eff.date, "%Y-%m-%d")
        except ValueError:
            continue

        if eff.decalage:
            b_month = f"{dt.year + 1}-01" if dt.month == 12 else f"{dt.year}-{dt.month + 1:02d}"
        else:
            b_month = f"{dt.year}-{dt.month:02d}"

        if b_month not in monthly_acc:
            continue

        amt = Decimal(str(t.amount))
        tr_type = eff.type
        category = eff.category

        if tr_type == "Revenu":
            monthly_acc[b_month]["income"] += amt
        elif tr_type == "Dépense fixe":
            monthly_acc[b_month]["fixed"] += -amt
        elif tr_type == "Dépense variable":
            monthly_acc[b_month]["variable"] += -amt
        elif tr_type == "Transfert":
            monthly_acc[b_month]["savings"] += amt

        if category:
            details = monthly_acc[b_month]["details"]
            if category not in details:
                details[category] = Decimal("0")
            if tr_type in ("Dépense fixe", "Dépense variable"):
                details[category] += -amt
            else:
                details[category] += amt

    monthly_data: Dict[str, Any] = {}
    for m, d in monthly_acc.items():
        monthly_data[m] = {
            "income": float(round(d["income"], 2)),
            "fixed": float(round(d["fixed"], 2)),
            "variable": float(round(d["variable"], 2)),
            "savings": float(round(d["savings"], 2)),
            "details": {k: float(round(v, 2)) for k, v in d["details"].items()},
            "budgets": d["budgets"],
        }

    budget_sums = {
        "income": sum(c["monthly_budget"] for c in categories if c["type"] == "Revenu"),
        "fixed": sum(c["monthly_budget"] for c in categories if c["type"] == "Dépense fixe"),
        "variable": sum(c["monthly_budget"] for c in categories if c["type"] == "Dépense variable"),
        "savings": sum(c["monthly_budget"] for c in categories if c["type"] == "Transfert"),
    }

    savings_rates = {
        sr.account_type: sr.rate for sr in session.scalars(select(SavingsRate)).all()
    }

    loans = [
        {
            "id": ln.id,
            "name": ln.name,
            "amount": ln.amount,
            "rate": ln.rate,
            "duration_months": ln.duration_months,
            "start_date": ln.start_date,
            "monthly_payment": ln.monthly_payment,
            "insurance": ln.insurance,
            "account_id": ln.account_id,
        }
        for ln in session.scalars(select(LoanDetail)).all()
    ]

    monthly_overrides = {
        (msr.account_id, msr.month): msr.rate
        for msr in session.scalars(
            select(MonthlySavingsRate).where(MonthlySavingsRate.year == year)
        ).all()
    }

    savings_details = []
    current_month = datetime.now().month
    for acc in accounts:
        if acc["type"] != "livret" or acc["include_in_budget_and_list"] == 0:
            continue

        txs = session.execute(
            select(Transaction.date, Transaction.amount)
            .where(Transaction.account_id == acc["id"])
            .order_by(Transaction.date.desc())
        ).all()

        rate_type = "Livret A"
        lbl_upper = acc["label"].upper()
        if "LEP" in lbl_upper:
            rate_type = "LEP"
        elif "LDD" in lbl_upper or "DEVELOPPEMENT DURABLE" in lbl_upper:
            rate_type = "LDD"

        base_rate = Decimal(str(savings_rates.get(rate_type, 3.0)))
        current_balance = Decimal(str(acc["balance"]))

        months_detail = []
        total_interest = Decimal("0")

        for m_idx in range(1, 13):
            last_day = calendar.monthrange(year, m_idx)[1]
            end_date_str = f"{year}-{m_idx:02d}-{last_day:02d}"

            diff = sum(
                (Decimal(str(tx.amount)) for tx in txs if tx.date > end_date_str),
                Decimal("0"),
            )
            month_end_balance = current_balance - diff
            rate_val = Decimal(str(monthly_overrides.get((acc["id"], m_idx), base_rate)))
            month_interest = month_end_balance * (rate_val / Decimal("100")) / Decimal("12")
            total_interest += month_interest

            months_detail.append(
                {
                    "month": m_idx,
                    "month_name": MONTH_NAMES_FR[m_idx - 1],
                    "balance": float(round(month_end_balance, 2)),
                    "rate": float(round(rate_val, 2)),
                    "interest": float(round(month_interest, 2)),
                }
            )

        current_rate = next(
            (m["rate"] for m in months_detail if m["month"] == current_month),
            float(base_rate),
        )
        savings_details.append(
            {
                "account_id": acc["id"],
                "label": acc["label"],
                "months": months_detail,
                "current_rate": round(current_rate, 2),
                "total_interest": float(round(total_interest, 2)),
            }
        )

    yr_rows = session.scalars(
        select(func.substr(Transaction.date, 1, 4)).distinct()
    ).all()
    available_years = [int(yr) for yr in yr_rows if yr and yr.isdigit()]
    current_yr = datetime.now().year
    for y in (current_yr, current_yr + 1):
        if y not in available_years:
            available_years.append(y)
    available_years = sorted(set(available_years), reverse=True)

    return {
        "accounts": accounts,
        "categories": categories,
        "monthly_data": monthly_data,
        "budget_sums": budget_sums,
        "savings_rates": savings_rates,
        "loans": loans,
        "savings_details": savings_details,
        "available_years": available_years,
    }
