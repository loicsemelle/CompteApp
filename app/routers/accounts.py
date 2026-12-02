from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import (
    AccountBudgetFlagPayload,
    AccountTypePayload,
    ManualAccountPayload,
    RenameAccountPayload,
)
from app.services import domain_service

router = APIRouter(prefix="/api/accounts", tags=["accounts"])


@router.get("")
def get_all_accounts(db: Session = Depends(get_db)):
    return domain_service.get_accounts(db)


@router.put("/{account_id}/type")
def edit_account_type(account_id: str, payload: AccountTypePayload, db: Session = Depends(get_db)):
    try:
        domain_service.update_account_type(db, account_id, payload.type)
        db.commit()
        return {"status": "success", "message": "Type de compte mis à jour."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.put("/{account_id}/budget-flag")
def edit_account_budget_flag(
    account_id: str, payload: AccountBudgetFlagPayload, db: Session = Depends(get_db)
):
    try:
        domain_service.update_account_budget_flag(db, account_id, payload.include)
        db.commit()
        return {"status": "success", "message": "Statut budgétaire du compte mis à jour."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/manual")
def create_manual_account(payload: ManualAccountPayload, db: Session = Depends(get_db)):
    try:
        domain_service.save_manual_account(
            db,
            account_id=payload.id,
            label=payload.label,
            account_type=payload.type,
            initial_balance=payload.balance,
        )
        db.commit()
        return {"status": "success", "message": "Compte manuel créé avec succès."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.put("/{account_id}/rename")
def api_rename_account(
    account_id: str, payload: RenameAccountPayload, db: Session = Depends(get_db)
):
    try:
        domain_service.rename_account(db, account_id, payload.label)
        db.commit()
        return {"status": "success", "message": "Compte renommé avec succès."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))
