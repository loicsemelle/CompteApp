from typing import Optional

from sqlalchemy import Float, ForeignKey, Index, Integer, PrimaryKeyConstraint, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Backend(Base):
    __tablename__ = "backends"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    module: Mapped[str] = mapped_column(String, nullable=False)
    config: Mapped[str] = mapped_column(Text, nullable=False)
    active: Mapped[int] = mapped_column(Integer, default=1)


class Setting(Base):
    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(String, primary_key=True)
    value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class SyncLog(Base):
    __tablename__ = "sync_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    timestamp: Mapped[str] = mapped_column(String, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    details: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class Account(Base):
    __tablename__ = "accounts"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    backend_name: Mapped[str] = mapped_column(String, nullable=False)
    label: Mapped[str] = mapped_column(String, nullable=False)
    balance: Mapped[float] = mapped_column(Float, nullable=False)
    type: Mapped[str] = mapped_column(String, default="courant")
    last_sync: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    include_in_budget_and_list: Mapped[int] = mapped_column(Integer, default=1)
    rate: Mapped[float] = mapped_column(Float, default=3.0)


class Category(Base):
    __tablename__ = "categories"

    name: Mapped[str] = mapped_column(String, primary_key=True)
    type: Mapped[str] = mapped_column(String, nullable=False)
    monthly_budget: Mapped[float] = mapped_column(Float, default=0.0)


class CategorizationRule(Base):
    __tablename__ = "categorization_rules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pattern: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    category: Mapped[str] = mapped_column(
        String,
        ForeignKey("categories.name", ondelete="CASCADE"),
        nullable=False,
    )
    type: Mapped[str] = mapped_column(String, nullable=False)


class MonthlyBudget(Base):
    __tablename__ = "monthly_budgets"
    __table_args__ = (PrimaryKeyConstraint("category_name", "month"),)

    category_name: Mapped[str] = mapped_column(
        String,
        ForeignKey("categories.name", ondelete="CASCADE"),
        nullable=False,
    )
    month: Mapped[str] = mapped_column(String, nullable=False)
    budget: Mapped[float] = mapped_column(Float, nullable=False)


class Transaction(Base):
    __tablename__ = "transactions"
    __table_args__ = (
        Index("ix_transactions_account_date", "account_id", "date"),
        Index("ix_transactions_category", "category"),
        Index("ix_transactions_coming", "coming"),
        Index("ix_transactions_parent_id", "parent_transaction_id"),
        Index("ix_transactions_refund_for", "refund_for_transaction_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    account_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False,
    )
    date: Mapped[str] = mapped_column(String, nullable=False)
    rdate: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    label: Mapped[str] = mapped_column(Text, nullable=False)
    amount: Mapped[float] = mapped_column(Float, nullable=False)
    type: Mapped[str] = mapped_column(String, nullable=False)
    category: Mapped[Optional[str]] = mapped_column(
        String,
        ForeignKey("categories.name", onupdate="CASCADE"),
        nullable=True,
    )
    note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    checked: Mapped[int] = mapped_column(Integer, default=0)
    decalage: Mapped[int] = mapped_column(Integer, default=0)
    sync_timestamp: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    coming: Mapped[int] = mapped_column(Integer, default=0)
    parent_transaction_id: Mapped[Optional[str]] = mapped_column(
        String,
        ForeignKey("transactions.id", ondelete="CASCADE"),
        nullable=True,
    )
    refund_for_transaction_id: Mapped[Optional[str]] = mapped_column(
        String,
        ForeignKey("transactions.id", ondelete="SET NULL"),
        nullable=True,
    )


class SavingsRate(Base):
    __tablename__ = "savings_rates"

    account_type: Mapped[str] = mapped_column(String, primary_key=True)
    rate: Mapped[float] = mapped_column(Float, default=0.0)


class MonthlySavingsRate(Base):
    __tablename__ = "monthly_savings_rates"
    __table_args__ = (PrimaryKeyConstraint("account_id", "year", "month"),)

    account_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False,
    )
    year: Mapped[int] = mapped_column(Integer, nullable=False)
    month: Mapped[int] = mapped_column(Integer, nullable=False)
    rate: Mapped[float] = mapped_column(Float, nullable=False)


class LoanDetail(Base):
    __tablename__ = "loan_details"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    amount: Mapped[float] = mapped_column(Float, nullable=False)
    rate: Mapped[float] = mapped_column(Float, nullable=False)
    duration_months: Mapped[int] = mapped_column(Integer, nullable=False)
    start_date: Mapped[str] = mapped_column(String, nullable=False)
    monthly_payment: Mapped[float] = mapped_column(Float, nullable=False)
    insurance: Mapped[float] = mapped_column(Float, default=0.0)
    account_id: Mapped[Optional[str]] = mapped_column(
        String,
        ForeignKey("accounts.id", ondelete="SET NULL"),
        nullable=True,
    )


class LoanInstallmentLink(Base):
    __tablename__ = "loan_installment_links"
    __table_args__ = (
        PrimaryKeyConstraint("loan_id", "month_index"),
        Index("ix_loan_installment_links_tx", "transaction_id"),
    )

    loan_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("loan_details.id", ondelete="CASCADE"),
        nullable=False,
    )
    month_index: Mapped[int] = mapped_column(Integer, nullable=False)
    transaction_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("transactions.id", ondelete="CASCADE"),
        nullable=False,
    )


class Tag(Base):
    __tablename__ = "tags"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    color: Mapped[str] = mapped_column(String, default="#2563eb")


class TransactionTag(Base):
    __tablename__ = "transaction_tags"
    __table_args__ = (
        PrimaryKeyConstraint("transaction_id", "tag_id"),
        Index("ix_transaction_tags_tag_id", "tag_id"),
    )

    transaction_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("transactions.id", ondelete="CASCADE"),
        nullable=False,
    )
    tag_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("tags.id", ondelete="CASCADE"),
        nullable=False,
    )


class BalanceSnapshot(Base):
    __tablename__ = "balance_snapshots"
    __table_args__ = (
        PrimaryKeyConstraint("account_id", "date"),
        Index("ix_balance_snapshots_date", "date"),
    )

    account_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False,
    )
    date: Mapped[str] = mapped_column(String, nullable=False)
    balance: Mapped[float] = mapped_column(Float, nullable=False)
