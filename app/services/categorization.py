from typing import List, Optional, Tuple
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import CategorizationRule, Category


def load_rules(session: Session) -> List[Tuple[str, str, str]]:
    """Return all categorization rules as (PATTERN_UPPER, category, type)."""
    rows = session.execute(
        select(CategorizationRule.pattern, CategorizationRule.category, CategorizationRule.type)
    ).all()
    return [(r.pattern.upper(), r.category, r.type) for r in rows]


def resolve_category_and_type(
    session: Session,
    label: str,
    amount: float,
    category: Optional[str] = None,
    tr_type: Optional[str] = None,
    rules: Optional[List[Tuple[str, str, str]]] = None,
    positive_inclusive_zero: bool = False,
) -> Tuple[str, str]:
    """Resolve category and transaction type uniformly across sync, import, and manual entry."""
    clean_cat = category.strip() if isinstance(category, str) else category

    if not clean_cat or clean_cat == "None":
        active_rules = rules if rules is not None else load_rules(session)
        label_upper = (label or "").upper()
        for pattern, cat, typ in active_rules:
            if pattern in label_upper:
                return cat, typ

        is_income = (amount >= 0) if positive_inclusive_zero else (amount > 0)
        if is_income:
            return "Autre", "Revenu"
        return "Divers", "Dépense variable"

    if not tr_type:
        cat_type = session.scalar(
            select(Category.type).where(Category.name == clean_cat)
        )
        if cat_type:
            return clean_cat, cat_type
        is_income = (amount >= 0) if positive_inclusive_zero else (amount > 0)
        return clean_cat, ("Revenu" if is_income else "Dépense variable")

    return clean_cat, tr_type
