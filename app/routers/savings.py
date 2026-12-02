from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import MonthlySavingsRatePayload, SavingsRatePayload
from app.services import domain_service

router = APIRouter(tags=["savings"])


@router.post("/api/monthly-savings-rates")
def edit_monthly_savings_rate(
    payload: MonthlySavingsRatePayload, db: Session = Depends(get_db)
):
    try:
        domain_service.save_monthly_savings_rate(
            db, payload.account_id, payload.year, payload.month, payload.rate
        )
        db.commit()
        return {"status": "success", "message": "Taux d'intérêt mensuel enregistré."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/api/savings-rates")
def get_all_savings_rates(db: Session = Depends(get_db)):
    return domain_service.get_savings_rates(db)


@router.post("/api/savings-rates")
def edit_savings_rate(payload: SavingsRatePayload, db: Session = Depends(get_db)):
    try:
        domain_service.save_savings_rate(db, payload.account_type, payload.rate)
        db.commit()
        return {"status": "success", "message": "Taux d'intérêt enregistré."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))
