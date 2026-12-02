from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import LoanPayload
from app.services import domain_service

router = APIRouter(prefix="/api/loans", tags=["loans"])


@router.get("")
def get_all_loans(db: Session = Depends(get_db)):
    return domain_service.get_loans(db)


@router.post("")
def add_or_edit_loan(payload: LoanPayload, db: Session = Depends(get_db)):
    try:
        domain_service.save_loan(
            db,
            name=payload.name.strip(),
            amount=payload.amount,
            rate=payload.rate,
            duration_months=payload.duration_months,
            start_date=payload.start_date,
            monthly_payment=payload.monthly_payment,
            insurance=payload.insurance,
            account_id=payload.account_id,
            loan_id=payload.id,
        )
        db.commit()
        return {"status": "success", "message": "Crédit enregistré."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/{loan_id}")
def remove_loan(loan_id: int, db: Session = Depends(get_db)):
    try:
        domain_service.delete_loan(db, loan_id)
        db.commit()
        return {"status": "success", "message": "Crédit supprimé."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))
