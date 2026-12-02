"""Add transaction indexes and parent_transaction_id for splits

Revision ID: 002_indexes_and_splits
Revises: 001_initial_schema
Create Date: 2026-12-01
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect, text

revision: str = "002_indexes_and_splits"
down_revision: Union[str, Sequence[str], None] = "001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)

    tx_cols = {col["name"] for col in inspector.get_columns("transactions")}
    if "parent_transaction_id" not in tx_cols:
        op.add_column("transactions", sa.Column("parent_transaction_id", sa.String(), nullable=True))

    # Backfill parent_transaction_id for existing *_split_* rows when parent exists
    bind.execute(
        text(
            """
            UPDATE transactions
            SET parent_transaction_id = SUBSTR(id, 1, INSTR(id, '_split_') - 1)
            WHERE id LIKE '%_split_%'
              AND parent_transaction_id IS NULL
              AND EXISTS (
                  SELECT 1 FROM transactions p
                  WHERE p.id = SUBSTR(transactions.id, 1, INSTR(transactions.id, '_split_') - 1)
              )
            """
        )
    )

    existing_indexes = {idx["name"] for idx in inspector.get_indexes("transactions")}
    indexes = [
        ("ix_transactions_account_date", ["account_id", "date"]),
        ("ix_transactions_category", ["category"]),
        ("ix_transactions_coming", ["coming"]),
        ("ix_transactions_parent_id", ["parent_transaction_id"]),
    ]
    for idx_name, cols in indexes:
        if idx_name not in existing_indexes:
            op.create_index(idx_name, "transactions", cols, unique=False)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    existing_indexes = {idx["name"] for idx in inspector.get_indexes("transactions")}
    for idx_name in (
        "ix_transactions_parent_id",
        "ix_transactions_coming",
        "ix_transactions_category",
        "ix_transactions_account_date",
    ):
        if idx_name in existing_indexes:
            op.drop_index(idx_name, table_name="transactions")
