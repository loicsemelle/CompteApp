from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class BackendPayload(BaseModel):
    name: str = Field(..., description="Unique backend name")
    module: str = Field(..., description="Woob bank module name")
    config: Dict[str, Any] = Field(..., description="Configuration dictionary containing credentials")
    active: bool = Field(True, description="Whether this backend is active")


class SettingsPayload(BaseModel):
    sync_interval_hours: int = Field(..., ge=0, le=720)


class AccountTypePayload(BaseModel):
    type: str = Field(..., description="Account type: courant, livret, investissement, pret, autre")


class AccountBudgetFlagPayload(BaseModel):
    include: bool = Field(..., description="Whether to include in budget and transaction list")


class ManualAccountPayload(BaseModel):
    id: str
    label: str
    type: str
    balance: float = 0.0


class RenameAccountPayload(BaseModel):
    label: str


class CategoryPayload(BaseModel):
    name: str = Field(..., description="Unique category name")
    type: str = Field(..., description="Category type: Revenu, Dépense fixe, Dépense variable, Transfert")
    monthly_budget: float = Field(0.0, description="Monthly budget limit/target")


class RenameCategoryPayload(BaseModel):
    old_name: str = Field(..., description="Original category name")
    new_name: str = Field(..., description="New category name")


class MonthlyBudgetPayload(BaseModel):
    category_name: str = Field(..., description="Category name")
    month: str = Field(..., description="Budget month (YYYY-MM)")
    budget: float = Field(..., description="Monthly budget limit/target")


class RulePayload(BaseModel):
    pattern: str = Field(..., description="Substring to search in labels")
    category: str = Field(..., description="Category to assign")
    type: str = Field(..., description="Type to assign: Revenu, Dépense fixe, Dépense variable, Transfert")


class TransactionUpdatePayload(BaseModel):
    label: Optional[str] = None
    date: Optional[str] = None
    amount: Optional[float] = None
    account_id: Optional[str] = None
    category: Optional[str] = None
    note: Optional[str] = None
    checked: Optional[bool] = None
    decalage: Optional[bool] = None


class CreateTransactionPayload(BaseModel):
    account_id: str = Field(..., description="Target account ID")
    date: str = Field(..., description="Transaction date (YYYY-MM-DD)")
    label: str = Field(..., description="Transaction label / description")
    amount: float = Field(..., description="Amount in EUR (positive for income, negative for expense)")
    category: Optional[str] = None
    type: Optional[str] = None
    note: Optional[str] = None
    checked: bool = False
    decalage: bool = False


class SplitPart(BaseModel):
    amount: float
    category: Optional[str] = None
    note: Optional[str] = None


class SplitPayload(BaseModel):
    transaction_id: str
    parts: List[SplitPart]


class SavingsRatePayload(BaseModel):
    account_type: str = Field(..., description="Savings account type: Livret A, LDD, LEP")
    rate: float = Field(..., description="Applicable interest rate (%)")


class MonthlySavingsRatePayload(BaseModel):
    account_id: str
    year: int
    month: int
    rate: float


class LoanPayload(BaseModel):
    name: str = Field(..., description="Loan name")
    amount: float = Field(..., description="Loan amount borrowed")
    rate: float = Field(..., description="Annual interest rate (%)")
    duration_months: int = Field(..., description="Loan duration in months")
    start_date: str = Field(..., description="Payout date (YYYY-MM-DD)")
    monthly_payment: float = Field(..., description="Monthly payment amount")
    insurance: float = Field(0.0, description="Monthly insurance payment amount")
    account_id: Optional[str] = Field(None, description="Linked synced account ID")
    id: Optional[int] = Field(None, description="Optional ID for updates")
