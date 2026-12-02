import calendar
from datetime import datetime
from decimal import Decimal
from typing import Any, Dict, List, Optional

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models import (
    Account,
    BalanceSnapshot,
    Category,
    MonthlyBudget,
    Tag,
    Transaction,
    TransactionTag,
)


def get_end_of_month_forecast(session: Session, ref_date: Optional[datetime] = None) -> Dict[str, Any]:
    """Compute end-of-month projected balance, upcoming fixed bills, daily budget, and triage count."""
    now = ref_date or datetime.now()
    year = now.year
    month = now.month
    month_str = f"{year}-{month:02d}"
    days_in_month = calendar.monthrange(year, month)[1]
    days_remaining = max(1, days_in_month - now.day + 1)

    # Active accounts
    accounts = session.scalars(
        select(Account).where(Account.include_in_budget_and_list == 1)
    ).all()
    checking_balance = sum(
        (Decimal(str(a.balance)) for a in accounts if a.type == "courant"),
        Decimal("0"),
    )

    # Categories & month-specific budgets
    categories = session.scalars(select(Category)).all()
    specific_budgets = {
        mb.category_name: mb.budget
        for mb in session.scalars(
            select(MonthlyBudget).where(MonthlyBudget.month == month_str)
        ).all()
    }

    # Current month realized transactions (accounting for decalage)
    prev_year, prev_month = (year - 1, 12) if month == 1 else (year, month - 1)
    tx_rows = session.execute(
        select(
            Transaction.date,
            Transaction.amount,
            Transaction.type,
            Transaction.category,
            Transaction.decalage,
        )
        .join(Account, Transaction.account_id == Account.id)
        .where(
            Transaction.date >= f"{prev_year}-{prev_month:02d}-01",
            Transaction.date <= f"{year}-{month:02d}-{days_in_month:02d}",
            Account.include_in_budget_and_list == 1,
        )
    ).all()

    realized_by_cat: Dict[str, Decimal] = {}
    for t in tx_rows:
        try:
            dt = datetime.strptime(t.date, "%Y-%m-%d")
        except ValueError:
            continue
        if t.decalage:
            b_month = f"{dt.year + 1}-01" if dt.month == 12 else f"{dt.year}-{dt.month + 1:02d}"
        else:
            b_month = f"{dt.year}-{dt.month:02d}"
        if b_month != month_str or not t.category:
            continue

        amt = Decimal(str(t.amount))
        if t.type in ("Dépense fixe", "Dépense variable"):
            realized_by_cat[t.category] = realized_by_cat.get(t.category, Decimal("0")) + (-amt)
        elif t.type == "Revenu":
            realized_by_cat[t.category] = realized_by_cat.get(t.category, Decimal("0")) + amt

    expected_income_remaining = Decimal("0")
    expected_fixed_remaining = Decimal("0")
    expected_variable_remaining = Decimal("0")
    upcoming_fixed: List[Dict[str, Any]] = []

    for cat in categories:
        budget = Decimal(str(specific_budgets.get(cat.name, cat.monthly_budget)))
        if budget <= 0:
            continue
        realized = realized_by_cat.get(cat.name, Decimal("0"))
        remaining = max(Decimal("0"), budget - realized)

        if cat.type == "Revenu":
            expected_income_remaining += remaining
        elif cat.type == "Dépense fixe":
            expected_fixed_remaining += remaining
            if remaining > 0:
                upcoming_fixed.append(
                    {
                        "category": cat.name,
                        "budget": float(round(budget, 2)),
                        "realized": float(round(realized, 2)),
                        "remaining": float(round(remaining, 2)),
                    }
                )
        elif cat.type == "Dépense variable":
            expected_variable_remaining += remaining

    upcoming_fixed.sort(key=lambda x: x["remaining"], reverse=True)

    projected_balance = checking_balance + expected_income_remaining - expected_fixed_remaining
    daily_variable_budget = expected_variable_remaining / Decimal(str(days_remaining))

    triage_count = int(
        session.scalar(
            select(func.count())
            .select_from(Transaction)
            .join(Account, Transaction.account_id == Account.id)
            .where(
                Account.include_in_budget_and_list == 1,
                Transaction.checked == 0,
                or_(
                    Transaction.category.is_(None),
                    Transaction.category == "",
                    Transaction.category.in_(["Divers", "Autre"]),
                ),
            )
        )
        or 0
    )

    return {
        "month": month_str,
        "days_remaining": days_remaining,
        "current_checking_balance": float(round(checking_balance, 2)),
        "expected_income_remaining": float(round(expected_income_remaining, 2)),
        "expected_fixed_remaining": float(round(expected_fixed_remaining, 2)),
        "expected_variable_remaining": float(round(expected_variable_remaining, 2)),
        "projected_end_of_month_balance": float(round(projected_balance, 2)),
        "daily_variable_budget": float(round(daily_variable_budget, 2)),
        "upcoming_fixed": upcoming_fixed,
        "triage_count": triage_count,
    }


def get_net_worth_history(session: Session, months: int = 12) -> List[Dict[str, Any]]:
    """Reconstruct monthly net worth history over the last `months` months."""
    now = datetime.now()
    month_points: List[tuple[int, int, str, str]] = []
    y, m = now.year, now.month
    for _ in range(months):
        last_day = calendar.monthrange(y, m)[1]
        month_points.append((y, m, f"{y}-{m:02d}", f"{y}-{m:02d}-{last_day:02d}"))
        m -= 1
        if m == 0:
            m = 12
            y -= 1
    month_points.reverse()

    accounts = session.scalars(select(Account)).all()
    if not accounts:
        return [
            {
                "month": m_str,
                "net_worth": 0.0,
                "assets": 0.0,
                "liabilities": 0.0,
                "courant": 0.0,
                "livret": 0.0,
                "investissement": 0.0,
                "pret": 0.0,
            }
            for _, _, m_str, _ in month_points
        ]

    earliest_month = month_points[0][2]
    all_txs = session.execute(
        select(Transaction.account_id, Transaction.date, Transaction.amount).where(
            Transaction.date >= f"{earliest_month}-01"
        )
    ).all()
    txs_by_acc: Dict[str, List[tuple[str, Decimal]]] = {}
    for row in all_txs:
        txs_by_acc.setdefault(row.account_id, []).append((row.date, Decimal(str(row.amount))))

    # Load snapshots grouped by (account_id, YYYY-MM) keeping latest date in month
    snaps = session.scalars(
        select(BalanceSnapshot).order_by(BalanceSnapshot.date.asc())
    ).all()
    snap_by_acc_month: Dict[tuple[str, str], Decimal] = {}
    for s in snaps:
        snap_by_acc_month[(s.account_id, s.date[:7])] = Decimal(str(s.balance))

    current_month_str = f"{now.year}-{now.month:02d}"
    history: List[Dict[str, Any]] = []

    for _, _, m_str, end_date in month_points:
        net_worth = Decimal("0")
        assets = Decimal("0")
        liabilities = Decimal("0")
        by_type = {
            "courant": Decimal("0"),
            "livret": Decimal("0"),
            "investissement": Decimal("0"),
            "pret": Decimal("0"),
        }

        for acc in accounts:
            if m_str == current_month_str:
                bal = Decimal(str(acc.balance))
            elif (acc.id, m_str) in snap_by_acc_month:
                bal = snap_by_acc_month[(acc.id, m_str)]
            else:
                diff = sum(
                    (amt for dt, amt in txs_by_acc.get(acc.id, ()) if dt > end_date),
                    Decimal("0"),
                )
                bal = Decimal(str(acc.balance)) - diff

            net_worth += bal
            if bal >= 0:
                assets += bal
            else:
                liabilities += abs(bal)

            if acc.type in by_type:
                by_type[acc.type] += bal

        history.append(
            {
                "month": m_str,
                "net_worth": float(round(net_worth, 2)),
                "assets": float(round(assets, 2)),
                "liabilities": float(round(liabilities, 2)),
                "courant": float(round(by_type["courant"], 2)),
                "livret": float(round(by_type["livret"], 2)),
                "investissement": float(round(by_type["investissement"], 2)),
                "pret": float(round(by_type["pret"], 2)),
            }
        )

    return history


def detect_internal_transfers(
    session: Session, apply: bool = False, max_days_diff: int = 3
) -> Dict[str, Any]:
    """Detect matching debit/credit pairs across different accounts within max_days_diff days."""
    txs = session.execute(
        select(
            Transaction.id,
            Transaction.account_id,
            Transaction.date,
            Transaction.label,
            Transaction.amount,
            Transaction.type,
            Account.label.label("account_label"),
        )
        .join(Account, Transaction.account_id == Account.id)
        .where(
            Transaction.type != "Transfert",
            Transaction.amount != 0,
        )
        .order_by(Transaction.date.desc())
    ).all()

    debits = [t for t in txs if t.amount < 0]
    credits = [t for t in txs if t.amount > 0]

    # Index credits by rounded positive amount in cents
    credits_by_cents: Dict[int, List[Any]] = {}
    for c in credits:
        cents = int(round(abs(c.amount) * 100))
        credits_by_cents.setdefault(cents, []).append(c)

    used_credit_ids = set()
    pairs: List[Dict[str, Any]] = []

    for d in debits:
        cents = int(round(abs(d.amount) * 100))
        candidates = credits_by_cents.get(cents, [])
        try:
            d_dt = datetime.strptime(d.date, "%Y-%m-%d")
        except ValueError:
            continue

        matched_c = None
        for c in candidates:
            if c.id in used_credit_ids or c.account_id == d.account_id:
                continue
            try:
                c_dt = datetime.strptime(c.date, "%Y-%m-%d")
            except ValueError:
                continue
            if abs((c_dt - d_dt).days) <= max_days_diff:
                matched_c = c
                break

        if matched_c is not None:
            used_credit_ids.add(matched_c.id)
            pairs.append(
                {
                    "debit_id": d.id,
                    "debit_date": d.date,
                    "debit_label": d.label,
                    "debit_account": d.account_label,
                    "credit_id": matched_c.id,
                    "credit_date": matched_c.date,
                    "credit_label": matched_c.label,
                    "credit_account": matched_c.account_label,
                    "amount": round(abs(d.amount), 2),
                }
            )

    updated_count = 0
    if apply and pairs:
        if session.get(Category, "Transfert") is None:
            session.add(Category(name="Transfert", type="Transfert", monthly_budget=0.0))
            session.flush()

        ids_to_update = []
        for p in pairs:
            ids_to_update.extend([p["debit_id"], p["credit_id"]])

        for tx_obj in session.scalars(
            select(Transaction).where(Transaction.id.in_(ids_to_update))
        ).all():
            tx_obj.category = "Transfert"
            tx_obj.type = "Transfert"
            updated_count += 1

    return {
        "pairs_count": len(pairs),
        "updated_count": updated_count,
        "pairs": pairs,
    }


# Tags
def get_tags(session: Session) -> List[Dict[str, Any]]:
    rows = session.scalars(select(Tag).order_by(Tag.name)).all()
    return [{"id": t.id, "name": t.name, "color": t.color} for t in rows]


def create_tag(session: Session, name: str, color: str = "#2563eb") -> Dict[str, Any]:
    clean_name = name.strip().lstrip("#")
    if not clean_name:
        raise ValueError("Le nom du tag est requis.")
    existing = session.scalar(select(Tag).where(func.lower(Tag.name) == clean_name.lower()))
    if existing:
        existing.color = color
        return {"id": existing.id, "name": existing.name, "color": existing.color}
    tag = Tag(name=clean_name, color=color)
    session.add(tag)
    session.flush()
    return {"id": tag.id, "name": tag.name, "color": tag.color}


def delete_tag(session: Session, tag_id: int) -> None:
    tag = session.get(Tag, tag_id)
    if tag:
        session.delete(tag)


def set_transaction_tags(session: Session, transaction_id: str, tag_ids: List[int]) -> None:
    tx = session.get(Transaction, transaction_id)
    if not tx:
        raise ValueError("Transaction non trouvée.")

    existing = session.scalars(
        select(TransactionTag).where(TransactionTag.transaction_id == transaction_id)
    ).all()
    for link in existing:
        session.delete(link)
    session.flush()

    for tid in set(tag_ids):
        if session.get(Tag, tid) is not None:
            session.add(TransactionTag(transaction_id=transaction_id, tag_id=tid))


def get_tags_summary(session: Session, year: Optional[int] = None) -> List[Dict[str, Any]]:
    if year is None:
        year = datetime.now().year

    tags = get_tags(session)
    if not tags:
        return []

    rows = session.execute(
        select(
            TransactionTag.tag_id,
            Transaction.amount,
            Transaction.type,
        )
        .join(Transaction, TransactionTag.transaction_id == Transaction.id)
        .where(Transaction.date.like(f"{year}-%"))
    ).all()

    agg: Dict[int, Dict[str, Any]] = {
        t["id"]: {"count": 0, "expenses": Decimal("0"), "incomes": Decimal("0")} for t in tags
    }
    for r in rows:
        entry = agg.get(r.tag_id)
        if not entry:
            continue
        entry["count"] += 1
        amt = Decimal(str(r.amount))
        if r.type in ("Dépense fixe", "Dépense variable") or amt < 0:
            entry["expenses"] += -amt if amt < 0 else -amt
        else:
            entry["incomes"] += amt

    return [
        {
            **t,
            "count": agg[t["id"]]["count"],
            "expenses": float(round(agg[t["id"]]["expenses"], 2)),
            "incomes": float(round(agg[t["id"]]["incomes"], 2)),
        }
        for t in tags
    ]


def apply_rule_to_existing(
    session: Session, pattern: str, category: str, tr_type: str
) -> int:
    """Apply a rule retroactively to uncategorized ('Divers', 'Autre', empty) transactions."""
    pat_upper = pattern.strip().upper()
    if not pat_upper:
        return 0

    candidates = session.scalars(
        select(Transaction).where(
            or_(
                Transaction.category.is_(None),
                Transaction.category == "",
                Transaction.category.in_(["Divers", "Autre"]),
            )
        )
    ).all()

    updated = 0
    for tx in candidates:
        if pat_upper in (tx.label or "").upper():
            tx.category = category
            tx.type = tr_type
            updated += 1
    return updated
