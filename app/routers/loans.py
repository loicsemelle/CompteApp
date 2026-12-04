from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import LoanPayload
from app.services import domain_service, loan_payment_service

router = APIRouter(prefix="/api/loans", tags=["loans"])


class LoanPaymentLinkPayload(BaseModel):
    transaction_id: Optional[str] = None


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


@router.get("/{loan_id}/payments")
def get_loan_payments(loan_id: int, db: Session = Depends(get_db)):
    try:
        return loan_payment_service.get_loan_payment_links(db, loan_id)
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.put("/{loan_id}/payments/{month_index}")
def link_loan_payment(
    loan_id: int,
    month_index: int,
    payload: LoanPaymentLinkPayload,
    db: Session = Depends(get_db),
):
    try:
        res = loan_payment_service.link_loan_payment(
            db, loan_id, month_index, payload.transaction_id
        )
        db.commit()
        return res
    except LookupError as e:
        db.rollback()
        raise HTTPException(status_code=404, detail=str(e))
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/{loan_id}/payment-candidates")
def get_loan_payment_candidates(
    loan_id: int,
    month_index: int,
    target_date: Optional[str] = None,
    search: Optional[str] = None,
    db: Session = Depends(get_db),
):
    try:
        return loan_payment_service.get_loan_payment_candidates(
            db, loan_id, month_index, target_date=target_date, search=search
        )
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/{loan_id}/auto-match-payments")
def auto_match_loan_payments(loan_id: int, db: Session = Depends(get_db)):
    try:
        res = loan_payment_service.auto_match_loan_payments(db, loan_id)
        db.commit()
        return res
    except LookupError as e:
        db.rollback()
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))
