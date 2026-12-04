import calendar
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import Account, LoanDetail, LoanInstallmentLink, Transaction


def _installment_date(start_date_str: str, month_index: int) -> datetime:
    start = datetime.strptime(start_date_str, "%Y-%m-%d")
    total_months = (start.month - 1) + month_index
    year = start.year + total_months // 12
    month = (total_months % 12) + 1
    max_day = calendar.monthrange(year, month)[1]
    return datetime(year, month, min(start.day, max_day))


def get_loan_payment_links(session: Session, loan_id: int) -> List[Dict[str, Any]]:
    loan = session.get(LoanDetail, loan_id)
    if not loan:
        raise LookupError("Crédit introuvable.")

    rows = session.execute(
        select(
            LoanInstallmentLink.month_index,
            LoanInstallmentLink.transaction_id,
            Transaction.date,
            Transaction.label,
            Transaction.amount,
            Transaction.category,
            Account.label.label("account_label"),
        )
        .join(Transaction, LoanInstallmentLink.transaction_id == Transaction.id)
        .join(Account, Transaction.account_id == Account.id)
        .where(LoanInstallmentLink.loan_id == loan_id)
        .order_by(LoanInstallmentLink.month_index.asc())
    ).all()

    return [
        {
            "month_index": r.month_index,
            "transaction_id": r.transaction_id,
            "date": r.date,
            "label": r.label,
            "amount": r.amount,
            "category": r.category,
            "account_label": r.account_label,
        }
        for r in rows
    ]


def link_loan_payment(
    session: Session,
    loan_id: int,
    month_index: int,
    transaction_id: Optional[str],
) -> Dict[str, Any]:
    loan = session.get(LoanDetail, loan_id)
    if not loan:
        raise LookupError("Crédit introuvable.")
    if month_index < 1 or month_index > loan.duration_months:
        raise ValueError("Numéro d'échéance invalide.")

    session.execute(
        delete(LoanInstallmentLink).where(
            LoanInstallmentLink.loan_id == loan_id,
            LoanInstallmentLink.month_index == month_index,
        )
    )

    if not transaction_id:
        return {"status": "unlinked", "loan_id": loan_id, "month_index": month_index}

    tx = session.get(Transaction, transaction_id)
    if not tx:
        raise ValueError("Transaction introuvable.")
    if tx.amount >= 0:
        raise ValueError("La transaction doit être un débit (montant négatif).")

    session.execute(
        delete(LoanInstallmentLink).where(LoanInstallmentLink.transaction_id == transaction_id)
    )
    session.add(
        LoanInstallmentLink(
            loan_id=loan_id,
            month_index=month_index,
            transaction_id=transaction_id,
        )
    )
    return {
        "status": "linked",
        "loan_id": loan_id,
        "month_index": month_index,
        "transaction_id": transaction_id,
    }


def get_loan_payment_candidates(
    session: Session,
    loan_id: int,
    month_index: int,
    target_date: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = 15,
) -> List[Dict[str, Any]]:
    loan = session.get(LoanDetail, loan_id)
    if not loan:
        raise LookupError("Crédit introuvable.")

    ref_dt: Optional[datetime] = None
    if target_date:
        try:
            ref_dt = datetime.strptime(target_date, "%Y-%m-%d")
        except ValueError:
            ref_dt = None
    if ref_dt is None:
        try:
            ref_dt = _installment_date(loan.start_date, month_index)
        except ValueError:
            ref_dt = datetime.now()

    used_tx_ids = set(
        session.scalars(select(LoanInstallmentLink.transaction_id)).all()
    )

    filters = [
        Transaction.amount < 0,
        Account.include_in_budget_and_list == 1,
    ]
    if used_tx_ids:
        filters.append(~Transaction.id.in_(used_tx_ids))

    if search and search.strip():
        filters.append(Transaction.label.ilike(f"%{search.strip()}%"))
    else:
        date_min = (ref_dt - timedelta(days=20)).strftime("%Y-%m-%d")
        date_max = (ref_dt + timedelta(days=20)).strftime("%Y-%m-%d")
        filters.append(Transaction.date >= date_min)
        filters.append(Transaction.date <= date_max)

    rows = session.execute(
        select(
            Transaction.id,
            Transaction.date,
            Transaction.label,
            Transaction.amount,
            Transaction.category,
            Account.label.label("account_label"),
        )
        .join(Account, Transaction.account_id == Account.id)
        .where(*filters)
        .order_by(Transaction.date.desc())
        .limit(100)
    ).all()

    if not rows:
        return []

    total_expected = loan.monthly_payment + (loan.insurance or 0.0)

    def _score(r: Any) -> tuple[int, int, float]:
        amt = abs(float(r.amount))
        best_amt_diff = min(
            abs(amt - loan.monthly_payment),
            abs(amt - total_expected),
        )
        exact_amt = 0 if best_amt_diff <= 0.05 else (1 if best_amt_diff <= 2.0 else 2)
        try:
            dt = datetime.strptime(r.date, "%Y-%m-%d")
            days_diff = abs((ref_dt - dt).days)
        except ValueError:
            days_diff = 999
        return (exact_amt, days_diff, best_amt_diff)

    sorted_rows = sorted(rows, key=_score)[:limit]
    return [
        {
            "id": r.id,
            "date": r.date,
            "label": r.label,
            "amount": r.amount,
            "category": r.category,
            "account_label": r.account_label,
        }
        for r in sorted_rows
    ]


def auto_match_loan_payments(
    session: Session,
    loan_id: int,
    max_days_diff: int = 10,
    max_amount_diff: float = 1.0,
) -> Dict[str, Any]:
    loan = session.get(LoanDetail, loan_id)
    if not loan:
        raise LookupError("Crédit introuvable.")

    existing_months = set(
        session.scalars(
            select(LoanInstallmentLink.month_index).where(
                LoanInstallmentLink.loan_id == loan_id
            )
        ).all()
    )
    used_tx_ids = set(
        session.scalars(select(LoanInstallmentLink.transaction_id)).all()
    )

    tx_stmt = (
        select(Transaction.id, Transaction.date, Transaction.amount)
        .join(Account, Transaction.account_id == Account.id)
        .where(
            Transaction.amount < 0,
            Account.include_in_budget_and_list == 1,
        )
    )
    if used_tx_ids:
        tx_stmt = tx_stmt.where(~Transaction.id.in_(used_tx_ids))

    candidates = session.execute(tx_stmt).all()
    parsed_cands: List[tuple[Any, datetime, float]] = []
    for c in candidates:
        try:
            dt = datetime.strptime(c.date, "%Y-%m-%d")
        except ValueError:
            continue
        parsed_cands.append((c, dt, abs(float(c.amount))))

    targets = [
        t
        for t in {
            round(float(loan.monthly_payment), 2),
            round(float(loan.monthly_payment) + float(loan.insurance or 0.0), 2),
        }
        if t > 0
    ]

    matched_count = 0
    if targets:
        for m_idx in range(1, loan.duration_months + 1):
            if m_idx in existing_months:
                continue
            try:
                due_dt = _installment_date(loan.start_date, m_idx)
            except ValueError:
                continue

            best: Optional[tuple[float, int, Any]] = None
            for c, tx_dt, tx_abs in parsed_cands:
                if c.id in used_tx_ids:
                    continue
                days_diff = abs((tx_dt - due_dt).days)
                if days_diff > max_days_diff:
                    continue
                amt_diff = min(abs(tx_abs - t) for t in targets)
                if amt_diff > max_amount_diff:
                    continue
                score = (amt_diff, days_diff)
                if best is None or score < (best[0], best[1]):
                    best = (amt_diff, days_diff, c)

            if best is not None:
                chosen = best[2]
                used_tx_ids.add(chosen.id)
                session.add(
                    LoanInstallmentLink(
                        loan_id=loan_id,
                        month_index=m_idx,
                        transaction_id=chosen.id,
                    )
                )
                matched_count += 1

    session.flush()
    return {
        "matched_count": matched_count,
        "links": get_loan_payment_links(session, loan_id),
    }
