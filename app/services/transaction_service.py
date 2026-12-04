from datetime import datetime
from decimal import Decimal
import hashlib
from typing import Any, Dict, List, Optional, Tuple
import uuid

from sqlalchemy import func, or_, select
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.models import Account, Category, Tag, Transaction, TransactionTag
from app.services.categorization import load_rules, resolve_category_and_type


def save_transactions(session: Session, transactions: List[Dict[str, Any]]) -> int:
    rules = load_rules(session)
    inserted_count = 0
    sync_timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    for t in transactions:
        amount = float(t["amount"])
        label = t["label"]
        category, tr_type = resolve_category_and_type(
            session,
            label=label,
            amount=amount,
            category=t.get("category"),
            tr_type=t.get("type"),
            rules=rules,
            positive_inclusive_zero=False,
        )
        coming_val = 1 if t.get("coming") else 0

        stmt = sqlite_insert(Transaction).values(
            id=t["id"],
            account_id=t["account_id"],
            date=t["date"],
            rdate=t.get("rdate"),
            label=label,
            amount=amount,
            type=tr_type,
            category=category,
            note=t.get("note", ""),
            checked=t.get("checked", 0),
            decalage=t.get("decalage", 0),
            sync_timestamp=sync_timestamp,
            coming=coming_val,
        )
        stmt = stmt.on_conflict_do_update(
            index_elements=[Transaction.id],
            set_={
                "sync_timestamp": stmt.excluded.sync_timestamp,
                "coming": stmt.excluded.coming,
            },
        )
        session.execute(stmt)
        inserted_count += 1

    return inserted_count


def save_imported_transactions(
    session: Session,
    account_id: str,
    parsed_transactions: List[Dict[str, Any]],
) -> int:
    rules = load_rules(session)
    imported_count = 0
    incoming_sig_counts: Dict[Tuple[str, str, float], int] = {}
    sync_timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    for t in parsed_transactions:
        t_date = t["date"]
        label = t["label"]
        amount = float(t["amount"])
        fitid = t.get("fitid")

        if fitid:
            tr_id = f"fitid_{fitid}"
        else:
            key = (t_date, label, amount)
            count = incoming_sig_counts.get(key, 0)
            incoming_sig_counts[key] = count + 1
            hash_input = f"{account_id}_{t_date}_{amount}_{label}_{count}"
            tr_id = "stable_" + hashlib.md5(hash_input.encode("utf-8")).hexdigest()[:16]

        existing = session.scalar(
            select(Transaction.id).where(
                or_(
                    Transaction.id == tr_id,
                    Transaction.parent_transaction_id == tr_id,
                    Transaction.id.like(f"{tr_id}_split_%"),
                )
            )
        )
        if existing is not None:
            continue

        category, tr_type = resolve_category_and_type(
            session,
            label=label,
            amount=amount,
            rules=rules,
            positive_inclusive_zero=False,
        )

        stmt = (
            sqlite_insert(Transaction)
            .values(
                id=tr_id,
                account_id=account_id,
                date=t_date,
                rdate=t_date,
                label=label,
                amount=amount,
                type=tr_type,
                category=category,
                note="",
                checked=0,
                decalage=0,
                sync_timestamp=sync_timestamp,
                coming=0,
            )
            .on_conflict_do_nothing(index_elements=[Transaction.id])
        )
        res = session.execute(stmt)
        if res.rowcount and res.rowcount > 0:
            imported_count += 1

    return imported_count


def get_transactions(
    session: Session,
    limit: int = 1000,
    offset: int = 0,
    search: Optional[str] = None,
    account_id: Optional[str] = None,
    category: Optional[str] = None,
    tr_type: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    to_triage: bool = False,
    tag_id: Optional[int] = None,
    tx_id: Optional[str] = None,
) -> Tuple[List[Dict[str, Any]], int]:
    filters = [Transaction.id == tx_id] if tx_id else [Account.include_in_budget_and_list == 1]
    if search:
        filters.append(Transaction.label.ilike(f"%{search}%"))
    if account_id:
        filters.append(Transaction.account_id == account_id)
    if category:
        filters.append(Transaction.category == category)
    if tr_type:
        filters.append(Transaction.type == tr_type)
    if date_from:
        filters.append(Transaction.date >= date_from)
    if date_to:
        filters.append(Transaction.date <= date_to)
    if to_triage:
        filters.append(Transaction.checked == 0)
        filters.append(
            or_(
                Transaction.category.is_(None),
                Transaction.category == "",
                Transaction.category.in_(["Divers", "Autre"]),
            )
        )
    if tag_id is not None:
        tagged_ids_subq = select(TransactionTag.transaction_id).where(
            TransactionTag.tag_id == tag_id
        )
        filters.append(Transaction.id.in_(tagged_ids_subq))

    stmt = (
        select(
            Transaction.id,
            Transaction.account_id,
            Transaction.date,
            Transaction.rdate,
            Transaction.label,
            Transaction.amount,
            Transaction.type,
            Transaction.category,
            Transaction.note,
            Transaction.checked,
            Transaction.decalage,
            Transaction.sync_timestamp,
            Transaction.refund_for_transaction_id,
            Account.label.label("account_label"),
        )
        .join(Account, Transaction.account_id == Account.id)
        .where(*filters)
        .order_by(Transaction.date.desc(), Transaction.id.desc())
        .limit(limit)
        .offset(offset)
    )
    rows = [dict(r) for r in session.execute(stmt).mappings().all()]

    # Batch-load tags and refund metadata for returned transactions
    if rows:
        tx_ids = [r["id"] for r in rows]
        tag_rows = session.execute(
            select(
                TransactionTag.transaction_id,
                Tag.id,
                Tag.name,
                Tag.color,
            )
            .join(Tag, TransactionTag.tag_id == Tag.id)
            .where(TransactionTag.transaction_id.in_(tx_ids))
            .order_by(Tag.name)
        ).all()
        tags_map: Dict[str, List[Dict[str, Any]]] = {}
        for tr in tag_rows:
            tags_map.setdefault(tr.transaction_id, []).append(
                {"id": tr.id, "name": tr.name, "color": tr.color}
            )

        # Parent expense info for linked refunds
        parent_ids = {r["refund_for_transaction_id"] for r in rows if r.get("refund_for_transaction_id")}
        parent_map: Dict[str, Dict[str, Any]] = {}
        if parent_ids:
            for p in session.execute(
                select(Transaction.id, Transaction.label, Transaction.date).where(
                    Transaction.id.in_(parent_ids)
                )
            ).all():
                parent_map[p.id] = {"label": p.label, "date": p.date}

        # Linked refunds for expenses (total + details)
        linked_refund_rows = session.execute(
            select(
                Transaction.id,
                Transaction.refund_for_transaction_id,
                Transaction.date,
                Transaction.label,
                Transaction.amount,
            )
            .where(Transaction.refund_for_transaction_id.in_(tx_ids))
            .order_by(Transaction.date.desc())
        ).all()
        refunded_map: Dict[str, float] = {}
        linked_refunds_map: Dict[str, List[Dict[str, Any]]] = {}
        for lr in linked_refund_rows:
            parent_id = lr.refund_for_transaction_id
            refunded_map[parent_id] = refunded_map.get(parent_id, 0.0) + float(lr.amount or 0.0)
            linked_refunds_map.setdefault(parent_id, []).append(
                {
                    "id": lr.id,
                    "date": lr.date,
                    "label": lr.label,
                    "amount": lr.amount,
                }
            )

        for r in rows:
            r["tags"] = tags_map.get(r["id"], [])
            p_info = parent_map.get(r.get("refund_for_transaction_id") or "")
            r["refund_for_label"] = p_info["label"] if p_info else None
            r["refund_for_date"] = p_info["date"] if p_info else None
            r["refunded_amount"] = round(refunded_map.get(r["id"], 0.0), 2)
            r["linked_refunds"] = linked_refunds_map.get(r["id"], [])

    count_stmt = (
        select(func.count())
        .select_from(Transaction)
        .join(Account, Transaction.account_id == Account.id)
        .where(*filters)
    )
    total_count = int(session.scalar(count_stmt) or 0)
    return rows, total_count


def get_transaction_by_id(session: Session, tx_id: str) -> Optional[Dict[str, Any]]:
    rows, _ = get_transactions(session, limit=1, tx_id=tx_id)
    return rows[0] if rows else None


def update_transaction(
    session: Session,
    t_id: str,
    category: Optional[str] = None,
    note: Optional[str] = None,
    checked: Optional[bool] = None,
    decalage: Optional[bool] = None,
    label: Optional[str] = None,
    date: Optional[str] = None,
    amount: Optional[float] = None,
    account_id: Optional[str] = None,
) -> None:
    tx = session.get(Transaction, t_id)
    if not tx:
        raise LookupError("Transaction non trouvée.")

    old_account_id = tx.account_id
    old_amount = Decimal(str(tx.amount))

    if label is not None:
        clean_label = label.strip()
        if not clean_label:
            raise ValueError("Le libellé ne peut pas être vide.")
        tx.label = clean_label

    if date is not None:
        try:
            datetime.strptime(date, "%Y-%m-%d")
        except ValueError:
            raise ValueError("Format de date invalide (YYYY-MM-DD attendu).")
        if tx.rdate == tx.date or not tx.rdate:
            tx.rdate = date
        tx.date = date

    if account_id is not None and account_id != tx.account_id:
        target_acc = session.get(Account, account_id)
        if not target_acc:
            raise ValueError("Compte cible introuvable.")
        tx.account_id = account_id

    if amount is not None:
        tx.amount = float(amount)
        if tx.amount <= 0 and tx.refund_for_transaction_id:
            tx.refund_for_transaction_id = None
        if tx.amount >= 0:
            for child_ref in session.scalars(
                select(Transaction).where(Transaction.refund_for_transaction_id == tx.id)
            ).all():
                child_ref.refund_for_transaction_id = None

    if category is not None:
        tx.category = category
        cat_type = session.scalar(select(Category.type).where(Category.name == category))
        if cat_type:
            tx.type = cat_type
        for child_ref in session.scalars(
            select(Transaction).where(Transaction.refund_for_transaction_id == tx.id)
        ).all():
            child_ref.category = tx.category
            child_ref.type = tx.type
    if note is not None:
        tx.note = note
    if checked is not None:
        tx.checked = 1 if checked else 0
    if decalage is not None:
        tx.decalage = 1 if decalage else 0

    new_account_id = tx.account_id
    new_amount = Decimal(str(tx.amount))
    if old_account_id == new_account_id:
        if new_amount != old_amount:
            acc = session.get(Account, old_account_id)
            if acc and acc.backend_name == "Manuel":
                acc.balance = float(Decimal(str(acc.balance)) + (new_amount - old_amount))
    else:
        old_acc = session.get(Account, old_account_id)
        if old_acc and old_acc.backend_name == "Manuel":
            old_acc.balance = float(Decimal(str(old_acc.balance)) - old_amount)
        new_acc = session.get(Account, new_account_id)
        if new_acc and new_acc.backend_name == "Manuel":
            new_acc.balance = float(Decimal(str(new_acc.balance)) + new_amount)


def create_manual_transaction(
    session: Session,
    account_id: str,
    date: str,
    label: str,
    amount: float,
    category: Optional[str] = None,
    tr_type: Optional[str] = None,
    note: str = "",
    checked: bool | int = 0,
    decalage: bool | int = 0,
) -> str:
    resolved_cat, resolved_type = resolve_category_and_type(
        session,
        label=label,
        amount=amount,
        category=category,
        tr_type=tr_type,
        positive_inclusive_zero=True,
    )

    timestamp_slug = datetime.now().strftime("%Y%m%d%H%M%S")
    rand_slug = uuid.uuid4().hex[:8]
    tr_id = f"manual_{timestamp_slug}_{rand_slug}"
    sync_timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    tx = Transaction(
        id=tr_id,
        account_id=account_id,
        date=date,
        rdate=date,
        label=label,
        amount=amount,
        type=resolved_type,
        category=resolved_cat,
        note=note or "",
        checked=1 if checked else 0,
        decalage=1 if decalage else 0,
        sync_timestamp=sync_timestamp,
        coming=0,
    )
    session.add(tx)

    acc = session.get(Account, account_id)
    if acc and acc.backend_name == "Manuel":
        acc.balance = float(Decimal(str(acc.balance)) + Decimal(str(amount)))

    return tr_id


def split_transaction(session: Session, transaction_id: str, parts: List[Any]) -> None:
    orig_tx = session.get(Transaction, transaction_id)
    if not orig_tx:
        raise ValueError("Transaction non trouvée.")

    parsed_parts: List[Dict[str, Any]] = []
    for p in parts:
        if hasattr(p, "model_dump"):
            parsed_parts.append(p.model_dump())
        elif hasattr(p, "dict"):
            parsed_parts.append(p.dict())
        elif isinstance(p, dict):
            parsed_parts.append(p)
        else:
            parsed_parts.append(
                {
                    "amount": getattr(p, "amount"),
                    "category": getattr(p, "category", None),
                    "note": getattr(p, "note", None),
                }
            )

    if len(parsed_parts) < 2:
        raise ValueError("Il faut au moins 2 parts pour scinder une transaction.")

    total_parts = sum((Decimal(str(p["amount"])) for p in parsed_parts), Decimal("0"))
    orig_amount = Decimal(str(orig_tx.amount))
    if total_parts.quantize(Decimal("0.01")) != orig_amount.quantize(Decimal("0.01")):
        raise ValueError("La somme des parts doit être égale au montant total de la transaction d'origine.")

    # Remove existing split children
    existing_children = session.scalars(
        select(Transaction).where(
            or_(
                Transaction.parent_transaction_id == transaction_id,
                Transaction.id.like(f"{transaction_id}_split_%"),
            )
        )
    ).all()
    for child in existing_children:
        session.delete(child)
    session.flush()

    def _resolve_part_type(part_amount: float) -> str:
        if part_amount * orig_tx.amount < 0:
            return "Revenu" if part_amount >= 0 else "Dépense variable"
        return orig_tx.type

    p1 = parsed_parts[0]
    orig_tx.amount = float(p1["amount"])
    orig_tx.category = p1["category"]
    orig_tx.note = p1["note"]
    orig_tx.type = _resolve_part_type(float(p1["amount"]))

    for idx, p in enumerate(parsed_parts[1:], start=2):
        child = Transaction(
            id=f"{transaction_id}_split_{idx}",
            account_id=orig_tx.account_id,
            date=orig_tx.date,
            rdate=orig_tx.rdate,
            label=f"{orig_tx.label} (Part {idx})",
            amount=float(p["amount"]),
            type=_resolve_part_type(float(p["amount"])),
            category=p["category"],
            note=p["note"],
            checked=orig_tx.checked,
            decalage=orig_tx.decalage,
            sync_timestamp=orig_tx.sync_timestamp,
            coming=orig_tx.coming,
            parent_transaction_id=transaction_id,
        )
        session.add(child)


def delete_transaction(session: Session, transaction_id: str) -> None:
    tx = session.get(Transaction, transaction_id)
    if not tx:
        raise ValueError("Transaction non trouvée.")

    account_id = tx.account_id
    children = session.scalars(
        select(Transaction).where(
            or_(
                Transaction.parent_transaction_id == transaction_id,
                Transaction.id.like(f"{transaction_id}_split_%"),
            )
        )
    ).all()

    total_amount = Decimal(str(tx.amount)) + sum(
        (Decimal(str(c.amount)) for c in children), Decimal("0")
    )

    for child in children:
        session.delete(child)
    session.delete(tx)

    acc = session.get(Account, account_id)
    if acc and acc.backend_name == "Manuel":
        acc.balance = float(Decimal(str(acc.balance)) - total_amount)
