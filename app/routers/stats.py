from typing import Optional
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.services import stats_service

router = APIRouter(tags=["stats"])


@router.get("/api/stats")
def get_financial_stats(year: Optional[int] = None, db: Session = Depends(get_db)):
    return stats_service.get_financial_stats(db, year=year)
