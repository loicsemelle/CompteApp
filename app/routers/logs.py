from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.services import domain_service

router = APIRouter(prefix="/api/logs", tags=["logs"])


@router.get("")
def get_logs_history(limit: int = 100, db: Session = Depends(get_db)):
    return domain_service.get_logs(db, limit=limit)


@router.post("/clear")
def clear_logs_history(db: Session = Depends(get_db)):
    domain_service.clear_logs(db)
    domain_service.add_log(db, "INFO", "Historique des journaux réinitialisé.")
    db.commit()
    return {"status": "success", "message": "Journaux vidés."}
