"""Initial schema (idempotent for pre-Alembic databases)

Revision ID: 001_initial_schema
Revises:
Create Date: 2026-12-01
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision: str = "001_initial_schema"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _col_names(inspector, table_name: str) -> set[str]:
    return {col["name"] for col in inspector.get_columns(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "backends" not in existing_tables:
        op.create_table(
            "backends",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("name", sa.String(), nullable=False, unique=True),
            sa.Column("module", sa.String(), nullable=False),
            sa.Column("config", sa.Text(), nullable=False),
            sa.Column("active", sa.Integer(), server_default="1"),
        )

    if "settings" not in existing_tables:
        op.create_table(
            "settings",
            sa.Column("key", sa.String(), primary_key=True),
            sa.Column("value", sa.Text(), nullable=True),
        )

    if "sync_logs" not in existing_tables:
        op.create_table(
            "sync_logs",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("timestamp", sa.String(), nullable=False),
            sa.Column("status", sa.String(), nullable=False),
            sa.Column("message", sa.Text(), nullable=False),
            sa.Column("details", sa.Text(), nullable=True),
        )

    if "accounts" not in existing_tables:
        op.create_table(
            "accounts",
            sa.Column("id", sa.String(), primary_key=True),
            sa.Column("backend_name", sa.String(), nullable=False),
            sa.Column("label", sa.String(), nullable=False),
            sa.Column("balance", sa.Float(), nullable=False),
            sa.Column("type", sa.String(), server_default="courant"),
            sa.Column("last_sync", sa.String(), nullable=True),
            sa.Column("include_in_budget_and_list", sa.Integer(), server_default="1"),
            sa.Column("rate", sa.Float(), server_default="3.0"),
        )
    else:
        acc_cols = _col_names(inspector, "accounts")
        if "include_in_budget_and_list" not in acc_cols:
            op.add_column("accounts", sa.Column("include_in_budget_and_list", sa.Integer(), server_default="1"))
        if "rate" not in acc_cols:
            op.add_column("accounts", sa.Column("rate", sa.Float(), server_default="3.0"))

    if "categories" not in existing_tables:
        op.create_table(
            "categories",
            sa.Column("name", sa.String(), primary_key=True),
            sa.Column("type", sa.String(), nullable=False),
            sa.Column("monthly_budget", sa.Float(), server_default="0.0"),
        )

    if "transactions" not in existing_tables:
        op.create_table(
            "transactions",
            sa.Column("id", sa.String(), primary_key=True),
            sa.Column("account_id", sa.String(), sa.ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False),
            sa.Column("date", sa.String(), nullable=False),
            sa.Column("rdate", sa.String(), nullable=True),
            sa.Column("label", sa.Text(), nullable=False),
            sa.Column("amount", sa.Float(), nullable=False),
            sa.Column("type", sa.String(), nullable=False),
            sa.Column("category", sa.String(), sa.ForeignKey("categories.name", onupdate="CASCADE"), nullable=True),
            sa.Column("note", sa.Text(), nullable=True),
            sa.Column("checked", sa.Integer(), server_default="0"),
            sa.Column("decalage", sa.Integer(), server_default="0"),
            sa.Column("sync_timestamp", sa.String(), nullable=True),
            sa.Column("coming", sa.Integer(), server_default="0"),
        )
    else:
        tx_cols = _col_names(inspector, "transactions")
        if "coming" not in tx_cols:
            op.add_column("transactions", sa.Column("coming", sa.Integer(), server_default="0"))

    if "categorization_rules" not in existing_tables:
        op.create_table(
            "categorization_rules",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("pattern", sa.String(), nullable=False, unique=True),
            sa.Column("category", sa.String(), sa.ForeignKey("categories.name", ondelete="CASCADE"), nullable=False),
            sa.Column("type", sa.String(), nullable=False),
        )

    if "monthly_budgets" not in existing_tables:
        op.create_table(
            "monthly_budgets",
            sa.Column("category_name", sa.String(), sa.ForeignKey("categories.name", ondelete="CASCADE"), nullable=False),
            sa.Column("month", sa.String(), nullable=False),
            sa.Column("budget", sa.Float(), nullable=False),
            sa.PrimaryKeyConstraint("category_name", "month"),
        )

    if "savings_rates" not in existing_tables:
        op.create_table(
            "savings_rates",
            sa.Column("account_type", sa.String(), primary_key=True),
            sa.Column("rate", sa.Float(), server_default="0.0"),
        )

    if "monthly_savings_rates" not in existing_tables:
        op.create_table(
            "monthly_savings_rates",
            sa.Column("account_id", sa.String(), sa.ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False),
            sa.Column("year", sa.Integer(), nullable=False),
            sa.Column("month", sa.Integer(), nullable=False),
            sa.Column("rate", sa.Float(), nullable=False),
            sa.PrimaryKeyConstraint("account_id", "year", "month"),
        )

    if "loan_details" not in existing_tables:
        op.create_table(
            "loan_details",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("amount", sa.Float(), nullable=False),
            sa.Column("rate", sa.Float(), nullable=False),
            sa.Column("duration_months", sa.Integer(), nullable=False),
            sa.Column("start_date", sa.String(), nullable=False),
            sa.Column("monthly_payment", sa.Float(), nullable=False),
            sa.Column("insurance", sa.Float(), server_default="0.0"),
            sa.Column("account_id", sa.String(), sa.ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True),
        )
    else:
        loan_cols = _col_names(inspector, "loan_details")
        if "insurance" not in loan_cols:
            op.add_column("loan_details", sa.Column("insurance", sa.Float(), server_default="0.0"))
        if "account_id" not in loan_cols:
            op.add_column("loan_details", sa.Column("account_id", sa.String(), nullable=True))


def downgrade() -> None:
    pass
