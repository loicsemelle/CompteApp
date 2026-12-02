from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.schemas import BackendPayload
from app.services import domain_service

router = APIRouter(tags=["backends"])


@router.get("/api/backends", response_model=List[Dict[str, Any]])
def get_all_backends(db: Session = Depends(get_db)):
    result = domain_service.get_backends(db, include_secrets=False)
    db.commit()
    return result


@router.post("/api/backends")
def add_or_update_backend(payload: BackendPayload, db: Session = Depends(get_db)):
    try:
        domain_service.save_backend(
            db,
            name=payload.name.strip(),
            module=payload.module.strip(),
            config_dict=payload.config,
            active=payload.active,
        )
        db.commit()
        return {"status": "success", "message": f"Compte bancaire '{payload.name}' configuré."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Erreur d'écriture : {str(e)}")


@router.delete("/api/backends/{name}")
def remove_backend(name: str, db: Session = Depends(get_db)):
    try:
        domain_service.delete_backend(db, name)
        db.commit()
        return {"status": "success", "message": f"Compte bancaire '{name}' supprimé."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Erreur de suppression : {str(e)}")


@router.get("/api/woob/modules/{module_name}/config")
def get_module_config(module_name: str):
    from woob.core import Woob

    settings = get_settings()
    try:
        w = Woob(workdir=settings.woob_workdir, datadir=settings.woob_datadir)
        m = w.modules_loader.get_or_load_module(module_name)
        if not m:
            raise HTTPException(status_code=404, detail="Module non trouvé.")

        config_defs = []
        for key, val in m.config.items():
            if key in ("login", "password"):
                continue

            choices = None
            if hasattr(val, "choices") and val.choices:
                choices = [{"value": k, "label": str(v)} for k, v in val.choices.items()]

            config_defs.append(
                {
                    "key": key,
                    "label": val.label or key,
                    "default": val.default,
                    "type": "select"
                    if choices
                    else ("password" if "password" in key.lower() or "code" in key.lower() else "text"),
                    "choices": choices,
                    "required": val.required if hasattr(val, "required") else True,
                }
            )
        return config_defs
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
