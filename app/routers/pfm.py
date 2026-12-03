from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.services import domain_service, pfm_service

router = APIRouter(tags=["pfm"])


class DetectTransfersPayload(BaseModel):
    apply: bool = False
    max_days_diff: int = Field(3, ge=0, le=15)


class TagCreatePayload(BaseModel):
    name: str
    color: str = "#2563eb"


class TransactionTagsPayload(BaseModel):
    tag_ids: List[int]


class ApplyRulePayload(BaseModel):
    pattern: str
    category: str
    type: str


class RefundLinkPayload(BaseModel):
    expense_id: Optional[str] = None


@router.get("/api/stats/forecast")
def get_forecast(db: Session = Depends(get_db)):
    return pfm_service.get_end_of_month_forecast(db)


@router.get("/api/stats/net-worth-history")
def get_net_worth_history(
    months: int = Query(12, ge=3, le=60), db: Session = Depends(get_db)
):
    return pfm_service.get_net_worth_history(db, months=months)


@router.post("/api/transactions/detect-transfers")
def detect_transfers(payload: DetectTransfersPayload, db: Session = Depends(get_db)):
    try:
        result = pfm_service.detect_internal_transfers(
            db, apply=payload.apply, max_days_diff=payload.max_days_diff
        )
        if payload.apply:
            db.commit()
        return result
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/api/tags")
def list_tags(db: Session = Depends(get_db)):
    return pfm_service.get_tags(db)


@router.get("/api/tags/summary")
def tags_summary(year: Optional[int] = None, db: Session = Depends(get_db)):
    return pfm_service.get_tags_summary(db, year=year)


@router.post("/api/tags")
def create_tag(payload: TagCreatePayload, db: Session = Depends(get_db)):
    try:
        tag = pfm_service.create_tag(db, payload.name, payload.color)
        db.commit()
        return tag
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/api/tags/{tag_id}")
def delete_tag(tag_id: int, db: Session = Depends(get_db)):
    try:
        pfm_service.delete_tag(db, tag_id)
        db.commit()
        return {"status": "success", "message": "Tag supprimé."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.put("/api/transactions/{transaction_id}/tags")
def update_transaction_tags(
    transaction_id: str, payload: TransactionTagsPayload, db: Session = Depends(get_db)
):
    try:
        pfm_service.set_transaction_tags(db, transaction_id, payload.tag_ids)
        db.commit()
        return {"status": "success", "message": "Tags mis à jour."}
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/api/rules/apply")
def save_and_apply_rule(payload: ApplyRulePayload, db: Session = Depends(get_db)):
    try:
        clean_pattern = payload.pattern.strip().upper()
        domain_service.save_rule(db, clean_pattern, payload.category, payload.type)
        updated = pfm_service.apply_rule_to_existing(
            db, clean_pattern, payload.category, payload.type
        )
        db.commit()
        return {
            "status": "success",
            "updated_count": updated,
            "message": f"Règle enregistrée et appliquée à {updated} opération(s).",
        }
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.put("/api/transactions/{transaction_id}/refund-link")
def update_refund_link(
    transaction_id: str, payload: RefundLinkPayload, db: Session = Depends(get_db)
):
    try:
        res = pfm_service.link_refund(db, transaction_id, payload.expense_id)
        db.commit()
        return res
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/api/transactions/{transaction_id}/refund-candidates")
def list_refund_candidates(
    transaction_id: str,
    search: Optional[str] = None,
    db: Session = Depends(get_db),
):
    try:
        return pfm_service.get_refund_candidates(db, transaction_id, search=search)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
