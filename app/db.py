import os
import sqlite3
from typing import Any, Dict, List, Optional, Tuple

from app.config import get_settings
from app.database import run_migrations, session_scope
from app.seed import seed_defaults
from app.services import domain_service, transaction_service

DATABASE_PATH = os.environ.get("DATABASE_PATH", "data/db/config.db")


def get_database_path() -> str:
    return get_settings().database_path


def get_db_connection() -> sqlite3.Connection:
    db_path = get_database_path()
    db_dir = os.path.dirname(db_path)
    if db_dir and not os.path.exists(db_dir):
        os.makedirs(db_dir, exist_ok=True)

    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA busy_timeout = 5000;")
    return conn


def init_db() -> None:
    run_migrations()
    with session_scope() as session:
        seed_defaults(session)


# Backend Config Operations
def get_backends(include_secrets: bool = True) -> List[Dict[str, Any]]:
    with session_scope() as session:
        return domain_service.get_backends(session, include_secrets=include_secrets)


def save_backend(name: str, module: str, config_dict: Dict[str, Any], active: bool = True) -> None:
    with session_scope() as session:
        domain_service.save_backend(session, name, module, config_dict, active=active)


def delete_backend(name: str) -> None:
    with session_scope() as session:
        domain_service.delete_backend(session, name)


# Settings Operations
def get_setting(key: str, default: Any = None) -> Any:
    with session_scope() as session:
        return domain_service.get_setting(session, key, default=default)


def set_setting(key: str, value: Any) -> None:
    with session_scope() as session:
        domain_service.set_setting(session, key, value)


# Logs Operations
def add_log(status: str, message: str, details: Optional[str] = None) -> None:
    with session_scope() as session:
        domain_service.add_log(session, status, message, details=details)


def get_logs(limit: int = 100) -> List[Dict[str, Any]]:
    with session_scope() as session:
        return domain_service.get_logs(session, limit=limit)


def clear_logs() -> None:
    with session_scope() as session:
        domain_service.clear_logs(session)


# Account Operations
def save_account(
    account_id: str,
    backend_name: str,
    label: str,
    balance: float,
    account_type: str = "courant",
) -> None:
    with session_scope() as session:
        domain_service.save_account(session, account_id, backend_name, label, balance, account_type)


def save_manual_account(
    account_id: str,
    label: str,
    account_type: str,
    initial_balance: float = 0.0,
) -> None:
    with session_scope() as session:
        domain_service.save_manual_account(session, account_id, label, account_type, initial_balance)


def get_accounts() -> List[Dict[str, Any]]:
    with session_scope() as session:
        return domain_service.get_accounts(session)


def update_account_type(account_id: str, account_type: str) -> None:
    with session_scope() as session:
        domain_service.update_account_type(session, account_id, account_type)


def update_account_budget_flag(account_id: str, include_flag: bool) -> None:
    with session_scope() as session:
        domain_service.update_account_budget_flag(session, account_id, include_flag)


def rename_account(account_id: str, new_label: str) -> None:
    with session_scope() as session:
        domain_service.rename_account(session, account_id, new_label)


def update_account_rate(account_id: str, rate: float) -> None:
    with session_scope() as session:
        domain_service.update_account_rate(session, account_id, rate)


# Category Operations
def get_categories() -> List[Dict[str, Any]]:
    with session_scope() as session:
        return domain_service.get_categories(session)


def save_category(name: str, cat_type: str, monthly_budget: float = 0.0) -> None:
    with session_scope() as session:
        domain_service.save_category(session, name, cat_type, monthly_budget)


def delete_category(name: str) -> None:
    with session_scope() as session:
        domain_service.delete_category(session, name)


def rename_category_in_db(old_name: str, new_name: str) -> None:
    with session_scope() as session:
        domain_service.rename_category_in_db(session, old_name, new_name)


def save_monthly_budget(category_name: str, month: str, budget: float) -> None:
    with session_scope() as session:
        domain_service.save_monthly_budget(session, category_name, month, budget)


# Rule Operations
def get_rules() -> List[Dict[str, Any]]:
    with session_scope() as session:
        return domain_service.get_rules(session)


def save_rule(pattern: str, category: str, r_type: str) -> None:
    with session_scope() as session:
        domain_service.save_rule(session, pattern, category, r_type)


def delete_rule(rule_id: int) -> None:
    with session_scope() as session:
        domain_service.delete_rule(session, rule_id)


# Transaction Operations
def save_transactions(transactions: List[Dict[str, Any]]) -> int:
    with session_scope() as session:
        return transaction_service.save_transactions(session, transactions)


def save_imported_transactions(account_id: str, parsed_transactions: List[Dict[str, Any]]) -> int:
    with session_scope() as session:
        return transaction_service.save_imported_transactions(session, account_id, parsed_transactions)


def get_transactions(
    limit: int = 1000,
    offset: int = 0,
    search: Optional[str] = None,
    account_id: Optional[str] = None,
    category: Optional[str] = None,
    tr_type: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
) -> Tuple[List[Dict[str, Any]], int]:
    with session_scope() as session:
        return transaction_service.get_transactions(
            session,
            limit=limit,
            offset=offset,
            search=search,
            account_id=account_id,
            category=category,
            tr_type=tr_type,
            date_from=date_from,
            date_to=date_to,
        )


def update_transaction(
    t_id: str,
    category: Optional[str] = None,
    note: Optional[str] = None,
    checked: Optional[bool] = None,
    decalage: Optional[bool] = None,
) -> None:
    with session_scope() as session:
        transaction_service.update_transaction(session, t_id, category, note, checked, decalage)


def create_manual_transaction(
    account_id: str,
    date: str,
    label: str,
    amount: float,
    category: Optional[str] = None,
    tr_type: Optional[str] = None,
    note: str = "",
    checked: bool | int = 0,
    decalage: bool | int = 0,
) -> str:
    with session_scope() as session:
        return transaction_service.create_manual_transaction(
            session, account_id, date, label, amount, category, tr_type, note, checked, decalage
        )


def split_transaction(transaction_id: str, parts: List[Any]) -> None:
    with session_scope() as session:
        transaction_service.split_transaction(session, transaction_id, parts)


def delete_transaction(transaction_id: str) -> None:
    with session_scope() as session:
        transaction_service.delete_transaction(session, transaction_id)


# Savings Rates Operations
def get_savings_rates() -> List[Dict[str, Any]]:
    with session_scope() as session:
        return domain_service.get_savings_rates(session)


def save_savings_rate(account_type: str, rate: float) -> None:
    with session_scope() as session:
        domain_service.save_savings_rate(session, account_type, rate)


def get_monthly_savings_rates(account_id: str, year: int) -> Dict[int, float]:
    with session_scope() as session:
        return domain_service.get_monthly_savings_rates(session, account_id, year)


def save_monthly_savings_rate(account_id: str, year: int, month: int, rate: float) -> None:
    with session_scope() as session:
        domain_service.save_monthly_savings_rate(session, account_id, year, month, rate)


# Loan Operations
def get_loans() -> List[Dict[str, Any]]:
    with session_scope() as session:
        return domain_service.get_loans(session)


def save_loan(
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
    with session_scope() as session:
        domain_service.save_loan(
            session, name, amount, rate, duration_months, start_date, monthly_payment, insurance, account_id, loan_id
        )


def delete_loan(loan_id: int) -> None:
    with session_scope() as session:
        domain_service.delete_loan(session, loan_id)
