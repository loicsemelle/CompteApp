from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import CategorizationRule, Category, SavingsRate, Setting

DEFAULT_CATEGORIES = [
    # Revenus
    ("Salaire", "Revenu", 0.0),
    ("Allocations", "Revenu", 0.0),
    ("Remboursement", "Revenu", 0.0),
    ("Intérêts", "Revenu", 0.0),
    ("Autre", "Revenu", 0.0),
    # Dépenses fixes
    ("Logement / Crédit immobilier", "Dépense fixe", 0.0),
    ("Électricité", "Dépense fixe", 0.0),
    ("Eau", "Dépense fixe", 0.0),
    ("Internet", "Dépense fixe", 0.0),
    ("Téléphone", "Dépense fixe", 0.0),
    ("Assurances", "Dépense fixe", 0.0),
    ("Impôts", "Dépense fixe", 0.0),
    ("Abonnements", "Dépense fixe", 0.0),
    ("Frais bancaires", "Dépense fixe", 0.0),
    # Dépenses variables
    ("Courses alimentaires", "Dépense variable", 0.0),
    ("Restaurant", "Dépense variable", 0.0),
    ("Transports", "Dépense variable", 0.0),
    ("Santé", "Dépense variable", 0.0),
    ("Loisirs", "Dépense variable", 0.0),
    ("Habillement", "Dépense variable", 0.0),
    ("Équipement / Maison", "Dépense variable", 0.0),
    ("Vacances", "Dépense variable", 0.0),
    ("Cadeaux", "Dépense variable", 0.0),
    ("Divers", "Dépense variable", 0.0),
    # Transferts
    ("Transfert", "Transfert", 0.0),
]

DEFAULT_RULES = [
    ("CARREFOUR", "Courses alimentaires", "Dépense variable"),
    ("LECLERC", "Courses alimentaires", "Dépense variable"),
    ("AUCHAN", "Courses alimentaires", "Dépense variable"),
    ("LIDL", "Courses alimentaires", "Dépense variable"),
    ("ALDI", "Courses alimentaires", "Dépense variable"),
    ("SUPER U", "Courses alimentaires", "Dépense variable"),
    ("MONOPRIX", "Courses alimentaires", "Dépense variable"),
    ("SALAIRE", "Salaire", "Revenu"),
    ("CAF", "Allocations", "Revenu"),
    ("CPAM", "Remboursement", "Revenu"),
    ("EDF", "Électricité", "Dépense fixe"),
    ("ENGIE", "Électricité", "Dépense fixe"),
    ("VEOLIA", "Eau", "Dépense fixe"),
    ("SAUR", "Eau", "Dépense fixe"),
    ("ORANGE", "Internet", "Dépense fixe"),
    ("FREE", "Téléphone", "Dépense fixe"),
    ("SOSH", "Téléphone", "Dépense fixe"),
]

DEFAULT_SAVINGS_RATES = [
    ("Livret A", 3.0),
    ("LDD", 3.0),
    ("LEP", 4.0),
]


def seed_defaults(session: Session) -> None:
    """Seed generic default categories, rules, and savings rates if not yet initialized."""
    cat_loaded = session.scalar(
        select(Setting.value).where(Setting.key == "default_categories_loaded")
    )
    if not cat_loaded:
        for name, cat_type, budget in DEFAULT_CATEGORIES:
            existing = session.get(Category, name)
            if existing:
                existing.type = cat_type
            else:
                session.add(Category(name=name, type=cat_type, monthly_budget=budget))
        session.merge(Setting(key="default_categories_loaded", value="1"))
        session.flush()

    rules_loaded = session.scalar(
        select(Setting.value).where(Setting.key == "default_rules_loaded")
    )
    if not rules_loaded:
        for pattern, cat_name, r_type in DEFAULT_RULES:
            existing_rule = session.scalar(
                select(CategorizationRule).where(CategorizationRule.pattern == pattern)
            )
            if existing_rule:
                existing_rule.category = cat_name
                existing_rule.type = r_type
            else:
                session.add(
                    CategorizationRule(pattern=pattern, category=cat_name, type=r_type)
                )
        session.merge(Setting(key="default_rules_loaded", value="1"))

    for acc_type, rate in DEFAULT_SAVINGS_RATES:
        existing_rate = session.get(SavingsRate, acc_type)
        if not existing_rate:
            session.add(SavingsRate(account_type=acc_type, rate=rate))
