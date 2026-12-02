import sqlite3
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import CategoryPayload, MonthlyBudgetPayload, RenameCategoryPayload, RulePayload
from app.services import domain_service

router = APIRouter(tags=["budgets"])


@router.get("/api/categories")
def get_all_categories(db: Session = Depends(get_db)):
    return domain_service.get_categories(db)


@router.post("/api/categories")
def add_or_update_category(payload: CategoryPayload, db: Session = Depends(get_db)):
    try:
        domain_service.save_category(db, payload.name.strip(), payload.type, payload.monthly_budget)
        db.commit()
        return {"status": "success", "message": f"Catégorie '{payload.name}' configurée."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/api/categories/rename")
def rename_category_route(payload: RenameCategoryPayload, db: Session = Depends(get_db)):
    try:
        old_n = payload.old_name.strip()
        new_n = payload.new_name.strip()
        if not old_n or not new_n:
            raise HTTPException(status_code=400, detail="Les noms ancien et nouveau sont requis.")
        if old_n == new_n:
            return {"status": "success", "message": "Aucun changement nécessaire."}
        domain_service.rename_category_in_db(db, old_n, new_n)
        db.commit()
        return {"status": "success", "message": f"Catégorie renommée de '{old_n}' vers '{new_n}'."}
    except HTTPException:
        db.rollback()
        raise
    except sqlite3.IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail="Une catégorie portant ce nom existe déjà.")
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/api/monthly-budgets")
def add_or_update_monthly_budget(payload: MonthlyBudgetPayload, db: Session = Depends(get_db)):
    try:
        domain_service.save_monthly_budget(
            db, payload.category_name.strip(), payload.month.strip(), payload.budget
        )
        db.commit()
        return {"status": "success", "message": "Budget ponctuel enregistré."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/api/categories/{name}")
def remove_category(name: str, db: Session = Depends(get_db)):
    try:
        domain_service.delete_category(db, name)
        db.commit()
        return {"status": "success", "message": "Catégorie supprimée."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/api/rules")
def get_all_rules(db: Session = Depends(get_db)):
    return domain_service.get_rules(db)


@router.post("/api/rules")
def add_or_edit_rule(payload: RulePayload, db: Session = Depends(get_db)):
    try:
        domain_service.save_rule(db, payload.pattern.strip(), payload.category, payload.type)
        db.commit()
        return {"status": "success", "message": "Règle enregistrée."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/api/rules/{rule_id}")
def remove_rule(rule_id: int, db: Session = Depends(get_db)):
    try:
        domain_service.delete_rule(db, rule_id)
        db.commit()
        return {"status": "success", "message": "Règle supprimée."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))
