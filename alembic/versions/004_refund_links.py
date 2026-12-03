"""Add refund_for_transaction_id to transactions

Revision ID: 004_refund_links
Revises: 003_pfm_features
Create Date: 2026-12-03
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision: str = "004_refund_links"
down_revision: Union[str, Sequence[str], None] = "003_pfm_features"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)

    tx_cols = {col["name"] for col in inspector.get_columns("transactions")}
    if "refund_for_transaction_id" not in tx_cols:
        op.add_column(
            "transactions",
            sa.Column("refund_for_transaction_id", sa.String(), nullable=True),
        )

    existing_indexes = {idx["name"] for idx in inspector.get_indexes("transactions")}
    if "ix_transactions_refund_for" not in existing_indexes:
        op.create_index(
            "ix_transactions_refund_for",
            "transactions",
            ["refund_for_transaction_id"],
            unique=False,
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    existing_indexes = {idx["name"] for idx in inspector.get_indexes("transactions")}
    if "ix_transactions_refund_for" in existing_indexes:
        op.drop_index("ix_transactions_refund_for", table_name="transactions")
