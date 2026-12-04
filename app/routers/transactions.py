from typing import Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.database import get_db
from app.importer import parse_csv, parse_ofx
from app.schemas import CreateTransactionPayload, SplitPayload, TransactionUpdatePayload
from app.services import domain_service, transaction_service

router = APIRouter(prefix="/api/transactions", tags=["transactions"])


@router.get("")
def get_all_transactions(
    limit: int = 100,
    offset: int = 0,
    search: Optional[str] = None,
    account_id: Optional[str] = None,
    category: Optional[str] = None,
    tr_type: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    to_triage: bool = False,
    tag_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    txs, total = transaction_service.get_transactions(
        db,
        limit=limit,
        offset=offset,
        search=search,
        account_id=account_id,
        category=category,
        tr_type=tr_type,
        date_from=date_from,
        date_to=date_to,
        to_triage=to_triage,
        tag_id=tag_id,
    )
    return {"transactions": txs, "total": total}


@router.get("/{transaction_id}")
def get_single_transaction(transaction_id: str, db: Session = Depends(get_db)):
    tx = transaction_service.get_transaction_by_id(db, transaction_id)
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction non trouvée.")
    return tx


@router.post("")
def api_create_transaction(payload: CreateTransactionPayload, db: Session = Depends(get_db)):
    try:
        tr_id = transaction_service.create_manual_transaction(
            db,
            account_id=payload.account_id,
            date=payload.date,
            label=payload.label.strip(),
            amount=payload.amount,
            category=payload.category,
            tr_type=payload.type,
            note=payload.note or "",
            checked=payload.checked,
            decalage=payload.decalage,
        )
        db.commit()
        return {"status": "success", "message": "Transaction ajoutée avec succès.", "id": tr_id}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/{transaction_id}")
def api_delete_transaction(transaction_id: str, db: Session = Depends(get_db)):
    try:
        transaction_service.delete_transaction(db, transaction_id)
        db.commit()
        return {"status": "success", "message": "Transaction supprimée avec succès."}
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.put("/{transaction_id}")
def edit_transaction(
    transaction_id: str, payload: TransactionUpdatePayload, db: Session = Depends(get_db)
):
    try:
        transaction_service.update_transaction(
            db,
            t_id=transaction_id,
            category=payload.category,
            note=payload.note,
            checked=payload.checked,
            decalage=payload.decalage,
            label=payload.label,
            date=payload.date,
            amount=payload.amount,
            account_id=payload.account_id,
        )
        db.commit()
        return {"status": "success", "message": "Transaction mise à jour."}
    except LookupError as e:
        db.rollback()
        raise HTTPException(status_code=404, detail=str(e))
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/import")
async def import_transactions(
    account_id: str = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    try:
        content = await file.read()
        filename = (file.filename or "").lower()

        if filename.endswith(".ofx"):
            res_ofx = parse_ofx(content)
            parsed_txs = res_ofx["transactions"]
            account_info = res_ofx["account_info"]

            if account_id == "auto_ofx":
                if not account_info or not account_info["id"]:
                    raise HTTPException(
                        status_code=400,
                        detail="Impossible de détecter automatiquement le compte. Les métadonnées du fichier OFX sont manquantes.",
                    )

                accounts = domain_service.get_accounts(db)
                existing_ids = {acc["id"] for acc in accounts}
                target_id = account_info["id"]
                if target_id not in existing_ids:
                    domain_service.save_manual_account(
                        db,
                        account_id=target_id,
                        label=account_info["label"],
                        account_type=account_info["type"],
                        initial_balance=account_info["balance"],
                    )
                account_id = target_id
        elif filename.endswith(".csv"):
            if account_id == "auto_ofx":
                raise HTTPException(
                    status_code=400,
                    detail="La détection automatique de compte n'est pas supportée pour les fichiers CSV. Veuillez sélectionner un compte ou en créer un.",
                )
            parsed_txs = parse_csv(content)
        else:
            raise HTTPException(
                status_code=400,
                detail="Format de fichier non supporté. Veuillez utiliser un fichier OFX ou CSV.",
            )

        if not parsed_txs:
            return {
                "status": "success",
                "imported_count": 0,
                "message": "Aucune transaction valide trouvée dans le fichier.",
            }

        imported_count = transaction_service.save_imported_transactions(db, account_id, parsed_txs)
        db.commit()
        return {
            "status": "success",
            "imported_count": imported_count,
            "message": f"{imported_count} transactions importées avec succès.",
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/split")
def api_split_transaction(payload: SplitPayload, db: Session = Depends(get_db)):
    try:
        transaction_service.split_transaction(db, payload.transaction_id, payload.parts)
        db.commit()
        return {"status": "success", "message": "Transaction scindée avec succès."}
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))
