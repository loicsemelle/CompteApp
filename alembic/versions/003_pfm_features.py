"""Add tags, transaction_tags, and balance_snapshots tables

Revision ID: 003_pfm_features
Revises: 002_indexes_and_splits
Create Date: 2026-12-01
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision: str = "003_pfm_features"
down_revision: Union[str, Sequence[str], None] = "002_indexes_and_splits"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "tags" not in existing_tables:
        op.create_table(
            "tags",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("name", sa.String(), nullable=False, unique=True),
            sa.Column("color", sa.String(), server_default="#2563eb"),
        )

    if "transaction_tags" not in existing_tables:
        op.create_table(
            "transaction_tags",
            sa.Column(
                "transaction_id",
                sa.String(),
                sa.ForeignKey("transactions.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "tag_id",
                sa.Integer(),
                sa.ForeignKey("tags.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.PrimaryKeyConstraint("transaction_id", "tag_id"),
        )
        op.create_index("ix_transaction_tags_tag_id", "transaction_tags", ["tag_id"], unique=False)

    if "balance_snapshots" not in existing_tables:
        op.create_table(
            "balance_snapshots",
            sa.Column(
                "account_id",
                sa.String(),
                sa.ForeignKey("accounts.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("date", sa.String(), nullable=False),
            sa.Column("balance", sa.Float(), nullable=False),
            sa.PrimaryKeyConstraint("account_id", "date"),
        )
        op.create_index("ix_balance_snapshots_date", "balance_snapshots", ["date"], unique=False)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    existing_tables = set(inspector.get_table_names())
    if "balance_snapshots" in existing_tables:
        op.drop_table("balance_snapshots")
    if "transaction_tags" in existing_tables:
        op.drop_table("transaction_tags")
    if "tags" in existing_tables:
        op.drop_table("tags")
