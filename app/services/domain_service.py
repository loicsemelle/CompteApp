from datetime import datetime
import sqlite3
from typing import Any, Dict, List, Optional

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models import (
    Account,
    Backend,
    BalanceSnapshot,
    CategorizationRule,
    Category,
    LoanDetail,
    MonthlyBudget,
    MonthlySavingsRate,
    SavingsRate,
    Setting,
    SyncLog,
    Transaction,
)
from app.security import decrypt_config, encrypt_config, mask_config, merge_config_secrets


# Backends
def get_backends(session: Session, include_secrets: bool = True) -> List[Dict[str, Any]]:
    rows = session.scalars(select(Backend)).all()
    backends: List[Dict[str, Any]] = []
    for r in rows:
        config_dict, needs_migration = decrypt_config(r.config)
        if needs_migration:
            r.config = encrypt_config(config_dict)
        backends.append(
            {
                "id": r.id,
                "name": r.name,
                "module": r.module,
                "config": config_dict if include_secrets else mask_config(config_dict),
                "active": bool(r.active),
            }
        )
    return backends


def save_backend(
    session: Session,
    name: str,
    module: str,
    config_dict: Dict[str, Any],
    active: bool = True,
) -> None:
    existing = session.scalar(select(Backend).where(Backend.name == name))
    final_config = dict(config_dict)
    if existing:
        existing_config, _ = decrypt_config(existing.config)
        final_config = merge_config_secrets(final_config, existing_config)
        existing.module = module
        existing.config = encrypt_config(final_config)
        existing.active = 1 if active else 0
    else:
        session.add(
            Backend(
                name=name,
                module=module,
                config=encrypt_config(final_config),
                active=1 if active else 0,
            )
        )


def delete_backend(session: Session, name: str) -> None:
    existing = session.scalar(select(Backend).where(Backend.name == name))
    if existing:
        session.delete(existing)


# Settings
def get_setting(session: Session, key: str, default: Any = None) -> Any:
    row = session.get(Setting, key)
    return row.value if row is not None else default


def set_setting(session: Session, key: str, value: Any) -> None:
    session.merge(Setting(key=key, value=str(value)))


# Logs
def add_log(session: Session, status: str, message: str, details: Optional[str] = None) -> None:
    session.add(
        SyncLog(
            timestamp=datetime.now().isoformat(),
            status=status,
            message=message,
            details=details,
        )
    )


def get_logs(session: Session, limit: int = 100) -> List[Dict[str, Any]]:
    rows = session.scalars(select(SyncLog).order_by(SyncLog.id.desc()).limit(limit)).all()
    return [
        {
            "id": r.id,
            "timestamp": r.timestamp,
            "status": r.status,
            "message": r.message,
            "details": r.details,
        }
        for r in rows
    ]


def clear_logs(session: Session) -> None:
    session.query(SyncLog).delete()


# Accounts
def save_account(
    session: Session,
    account_id: str,
    backend_name: str,
    label: str,
    balance: float,
    account_type: str = "courant",
) -> None:
    last_sync = datetime.now().isoformat()
    default_rate = 3.0
    lbl_upper = label.upper()
    if "LEP" in lbl_upper:
        default_rate = 4.0
    elif "LDD" in lbl_upper or "DEVELOPPEMENT DURABLE" in lbl_upper:
        default_rate = 3.0

    existing = session.get(Account, account_id)
    if existing:
        existing.backend_name = backend_name
        existing.balance = balance
        if existing.type == "courant" and account_type != "courant":
            existing.type = account_type
        existing.last_sync = last_sync
    else:
        session.add(
            Account(
                id=account_id,
                backend_name=backend_name,
                label=label,
                balance=balance,
                type=account_type,
                last_sync=last_sync,
                rate=default_rate,
            )
        )

    # Record daily balance snapshot for net worth history
    today_str = datetime.now().strftime("%Y-%m-%d")
    session.merge(BalanceSnapshot(account_id=account_id, date=today_str, balance=balance))


def save_manual_account(
    session: Session,
    account_id: str,
    label: str,
    account_type: str,
    initial_balance: float = 0.0,
) -> None:
    existing = session.get(Account, account_id)
    if existing:
        existing.label = label
        existing.type = account_type
    else:
        session.add(
            Account(
                id=account_id,
                backend_name="Manuel",
                label=label,
                balance=initial_balance,
                type=account_type,
                last_sync=datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                include_in_budget_and_list=1,
            )
        )


def get_accounts(session: Session) -> List[Dict[str, Any]]:
    rows = session.scalars(select(Account)).all()
    return [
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
        for a in rows
    ]


def update_account_type(session: Session, account_id: str, account_type: str) -> None:
    acc = session.get(Account, account_id)
    if acc:
        acc.type = account_type


def update_account_budget_flag(session: Session, account_id: str, include_flag: bool) -> None:
    acc = session.get(Account, account_id)
    if acc:
        acc.include_in_budget_and_list = 1 if include_flag else 0


def rename_account(session: Session, account_id: str, new_label: str) -> None:
    acc = session.get(Account, account_id)
    if acc:
        acc.label = new_label


def update_account_rate(session: Session, account_id: str, rate: float) -> None:
    acc = session.get(Account, account_id)
    if acc:
        acc.rate = rate


# Categories & Budgets
def get_categories(session: Session) -> List[Dict[str, Any]]:
    rows = session.scalars(
        select(Category).order_by(Category.type, Category.name)
    ).all()
    return [
        {"name": c.name, "type": c.type, "monthly_budget": c.monthly_budget}
        for c in rows
    ]


def save_category(session: Session, name: str, cat_type: str, monthly_budget: float = 0.0) -> None:
    existing = session.get(Category, name)
    if existing:
        existing.type = cat_type
        existing.monthly_budget = monthly_budget
    else:
        session.add(Category(name=name, type=cat_type, monthly_budget=monthly_budget))


def delete_category(session: Session, name: str) -> None:
    existing = session.get(Category, name)
    if existing:
        session.delete(existing)


def rename_category_in_db(session: Session, old_name: str, new_name: str) -> None:
    old_cat = session.get(Category, old_name)
    if not old_cat:
        raise ValueError(f"Catégorie '{old_name}' introuvable.")
    if session.get(Category, new_name):
        raise sqlite3.IntegrityError("Une catégorie portant ce nom existe déjà.")

    # Insert new category first so FK references remain valid with PRAGMA foreign_keys = ON
    session.add(
        Category(
            name=new_name,
            type=old_cat.type,
            monthly_budget=old_cat.monthly_budget,
        )
    )
    session.flush()

    session.execute(
        update(Transaction).where(Transaction.category == old_name).values(category=new_name)
    )
    session.execute(
        update(MonthlyBudget)
        .where(MonthlyBudget.category_name == old_name)
        .values(category_name=new_name)
    )
    session.execute(
        update(CategorizationRule)
        .where(CategorizationRule.category == old_name)
        .values(category=new_name)
    )
    session.delete(old_cat)


def save_monthly_budget(session: Session, category_name: str, month: str, budget: float) -> None:
    session.merge(MonthlyBudget(category_name=category_name, month=month, budget=budget))


# Rules
def get_rules(session: Session) -> List[Dict[str, Any]]:
    rows = session.scalars(
        select(CategorizationRule).order_by(CategorizationRule.pattern)
    ).all()
    return [
        {"id": r.id, "pattern": r.pattern, "category": r.category, "type": r.type}
        for r in rows
    ]


def save_rule(session: Session, pattern: str, category: str, r_type: str) -> None:
    existing = session.scalar(
        select(CategorizationRule).where(CategorizationRule.pattern == pattern)
    )
    if existing:
        existing.category = category
        existing.type = r_type
    else:
        session.add(CategorizationRule(pattern=pattern, category=category, type=r_type))


def delete_rule(session: Session, rule_id: int) -> None:
    existing = session.get(CategorizationRule, rule_id)
    if existing:
        session.delete(existing)


# Savings Rates
def get_savings_rates(session: Session) -> List[Dict[str, Any]]:
    rows = session.scalars(select(SavingsRate)).all()
    return [{"account_type": r.account_type, "rate": r.rate} for r in rows]


def save_savings_rate(session: Session, account_type: str, rate: float) -> None:
    session.merge(SavingsRate(account_type=account_type, rate=rate))


def get_monthly_savings_rates(session: Session, account_id: str, year: int) -> Dict[int, float]:
    rows = session.scalars(
        select(MonthlySavingsRate).where(
            MonthlySavingsRate.account_id == account_id,
            MonthlySavingsRate.year == year,
        )
    ).all()
    return {r.month: r.rate for r in rows}


def save_monthly_savings_rate(
    session: Session, account_id: str, year: int, month: int, rate: float
) -> None:
    session.merge(
        MonthlySavingsRate(account_id=account_id, year=year, month=month, rate=rate)
    )


# Loans
def get_loans(session: Session) -> List[Dict[str, Any]]:
    rows = session.scalars(select(LoanDetail)).all()
    return [
        {
            "id": l.id,
            "name": l.name,
            "amount": l.amount,
            "rate": l.rate,
            "duration_months": l.duration_months,
            "start_date": l.start_date,
            "monthly_payment": l.monthly_payment,
            "insurance": l.insurance,
            "account_id": l.account_id,
        }
        for l in rows
    ]


def save_loan(
    session: Session,
    name: str,
    amount: float,
    rate: float,
    duration_months: int,
    start_date: str,
    monthly_payment: float,
    insurance: float = 0.0,
    account_id: Optional[str] = None,
    loan_id: Optional[int] = None,
) -> None:
    if loan_id:
        existing = session.get(LoanDetail, loan_id)
        if existing:
            existing.name = name
            existing.amount = amount
            existing.rate = rate
            existing.duration_months = duration_months
            existing.start_date = start_date
            existing.monthly_payment = monthly_payment
            existing.insurance = insurance
            existing.account_id = account_id
            return
    session.add(
        LoanDetail(
            name=name,
            amount=amount,
            rate=rate,
            duration_months=duration_months,
            start_date=start_date,
            monthly_payment=monthly_payment,
            insurance=insurance,
            account_id=account_id,
        )
    )


def delete_loan(session: Session, loan_id: int) -> None:
    existing = session.get(LoanDetail, loan_id)
    if existing:
        session.delete(existing)
