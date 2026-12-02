from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.scheduler import configure_job
from app.schemas import SettingsPayload
from app.services import domain_service

router = APIRouter(prefix="/api/settings", tags=["settings"])


@router.get("")
def get_all_settings(db: Session = Depends(get_db)):
    return {
        "sync_interval_hours": int(domain_service.get_setting(db, "sync_interval_hours", 24))
    }


@router.post("")
def save_settings(payload: SettingsPayload, db: Session = Depends(get_db)):
    try:
        domain_service.set_setting(db, "sync_interval_hours", payload.sync_interval_hours)
        db.commit()
        configure_job()
        return {
            "status": "success",
            "message": "Paramètres enregistrés et planificateur mis à jour.",
        }
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Erreur d'écriture des paramètres : {str(e)}")
