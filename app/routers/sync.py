from fastapi import APIRouter, BackgroundTasks, Depends
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.db import add_log
from app.services import domain_service
from app.sync import (
    is_sync_in_progress,
    is_update_in_progress,
    run_sync_locked,
    update_woob_modules_locked,
)

router = APIRouter(tags=["sync"])


def run_sync_task():
    if is_sync_in_progress():
        return
    try:
        run_sync_locked()
    except Exception as e:
        add_log("FAILED", f"Erreur fatale lors de la synchronisation en arrière-plan : {str(e)}")


def run_update_task():
    if is_update_in_progress():
        return
    try:
        update_woob_modules_locked()
    except Exception as e:
        add_log("FAILED", f"Erreur fatale lors de la mise à jour des modules : {str(e)}")


@router.get("/api/status")
def get_status(db: Session = Depends(get_db)):
    return {
        "is_sync_running": is_sync_in_progress(),
        "is_update_running": is_update_in_progress(),
        "last_sync_status": domain_service.get_setting(db, "last_sync_status", "NEVER"),
        "last_sync_time": domain_service.get_setting(db, "last_sync_time", None),
    }


@router.post("/api/sync")
def trigger_manual_sync(background_tasks: BackgroundTasks):
    if is_sync_in_progress():
        return JSONResponse(
            status_code=400,
            content={"status": "error", "message": "La synchronisation est déjà en cours d'exécution."},
        )

    background_tasks.add_task(run_sync_task)
    return {"status": "success", "message": "Synchronisation démarrée en arrière-plan."}


@router.post("/api/woob/update")
def trigger_woob_update(background_tasks: BackgroundTasks):
    if is_update_in_progress():
        return JSONResponse(
            status_code=400,
            content={"status": "error", "message": "La mise à jour des modules est déjà en cours."},
        )

    background_tasks.add_task(run_update_task)
    return {"status": "success", "message": "Mise à jour des modules Woob lancée en arrière-plan."}
