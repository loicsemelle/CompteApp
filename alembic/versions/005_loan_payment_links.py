"""Add loan_installment_links table

Revision ID: 005_loan_payment_links
Revises: 004_refund_links
Create Date: 2026-12-04
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision: str = "005_loan_payment_links"
down_revision: Union[str, Sequence[str], None] = "004_refund_links"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)

    if "loan_installment_links" not in inspector.get_table_names():
        op.create_table(
            "loan_installment_links",
            sa.Column("loan_id", sa.Integer(), nullable=False),
            sa.Column("month_index", sa.Integer(), nullable=False),
            sa.Column("transaction_id", sa.String(), nullable=False),
            sa.ForeignKeyConstraint(["loan_id"], ["loan_details.id"], ondelete="CASCADE"),
            sa.ForeignKeyConstraint(["transaction_id"], ["transactions.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("loan_id", "month_index"),
        )
        op.create_index(
            "ix_loan_installment_links_tx",
            "loan_installment_links",
            ["transaction_id"],
            unique=False,
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if "loan_installment_links" in inspector.get_table_names():
        op.drop_index("ix_loan_installment_links_tx", table_name="loan_installment_links")
        op.drop_table("loan_installment_links")
