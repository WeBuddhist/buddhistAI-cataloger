"""Active time per document: whose turn it is, adding a visit's seconds, and totals."""
from datetime import date, datetime
from typing import Any, Dict, List, Optional

from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from outliner.models.active_time import ROLE_ANNOTATOR, ROLE_REVIEWER, OutlinerActiveTime
from outliner.models.outliner import OutlinerDocument, OutlinerSegment
from user.models.user import User

# Segment statuses that still wait for the reviewer's decision.
_AWAITING_REVIEW = ("unchecked", "checked")


def participant_role(document: OutlinerDocument, user_id: str) -> Optional[str]:
    """The user's side of this document: its annotator or its reviewer (never both)."""
    if document.user_id == user_id:
        return ROLE_ANNOTATOR
    if document.reviewer_id is not None and document.reviewer_id == user_id:
        return ROLE_REVIEWER
    return None


def turn_role(db: Session, document: OutlinerDocument, user_id: str) -> Optional[str]:
    """The role whose time counts if this user works on the document now, else None.

    Annotator: while outlining (status 'active'), and after submitting only while the
    reviewer has sent segments back ('rejected'). Reviewer: while the submitted document
    still has segments waiting for a decision (new, or fixed by the annotator after a
    rejection). Skipped or deleted documents, and anyone else, count nothing.
    """
    role = participant_role(document, user_id)
    status = (document.status or "").strip().lower()
    if role is None or status in ("skipped", "deleted"):
        return None

    def has_segment(condition) -> bool:
        q = select(OutlinerSegment.id).where(OutlinerSegment.document_id == document.id, condition).limit(1)
        return db.execute(q).first() is not None

    if role == ROLE_ANNOTATOR:
        if status == "active" or has_segment(OutlinerSegment.status == "rejected"):
            return ROLE_ANNOTATOR
        return None
    awaiting = or_(OutlinerSegment.status.in_(_AWAITING_REVIEW), OutlinerSegment.status.is_(None))
    if status in ("completed", "approved") and has_segment(awaiting):
        return ROLE_REVIEWER
    return None


def add_seconds(db: Session, document_id: str, user_id: str, role: str, seconds: int) -> None:
    """Add to today's (UTC) total. The add happens in the database, so two visits sent at
    the same moment are both counted."""
    now = datetime.utcnow()
    stmt = insert(OutlinerActiveTime).values(
        document_id=document_id, user_id=user_id, role=role, day=now.date(), seconds=seconds, updated_at=now
    )
    db.execute(
        stmt.on_conflict_do_update(
            index_elements=["document_id", "user_id", "role", "day"],
            set_={
                "seconds": OutlinerActiveTime.seconds + stmt.excluded.seconds,
                "updated_at": stmt.excluded.updated_at,
            },
        )
    )


def per_person(
    db: Session,
    start: Optional[date] = None,
    end: Optional[date] = None,
    user_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """One row per (person, role): documents worked on and seconds, inside the date range."""
    t = OutlinerActiveTime
    q = (
        select(
            t.user_id,
            t.role,
            func.coalesce(User.name, User.email, t.user_id),
            func.count(func.distinct(t.document_id)),
            func.sum(t.seconds),
        )
        .join(User, User.id == t.user_id)
        .group_by(t.user_id, t.role, User.name, User.email)
    )
    if start:
        q = q.where(t.day >= start)
    if end:
        q = q.where(t.day <= end)
    if user_id:
        q = q.where(t.user_id == user_id)
    return [
        {"user_id": uid, "role": role, "name": name, "documents": int(docs), "seconds": int(secs or 0)}
        for uid, role, name, docs, secs in db.execute(q).all()
    ]


def per_document(
    db: Session,
    start: Optional[date] = None,
    end: Optional[date] = None,
    user_id: Optional[str] = None,
    limit: int = 500,
) -> List[Dict[str, Any]]:
    """One row per document with time in the range: annotation and review seconds, most
    recently worked first."""
    t = OutlinerActiveTime
    annot = func.sum(t.seconds).filter(t.role == ROLE_ANNOTATOR)
    review = func.sum(t.seconds).filter(t.role == ROLE_REVIEWER)
    q = (
        select(
            t.document_id,
            OutlinerDocument.filename,
            OutlinerDocument.status,
            OutlinerDocument.user_id,
            OutlinerDocument.reviewer_id,
            annot,
            review,
            func.max(t.updated_at),
        )
        .join(OutlinerDocument, OutlinerDocument.id == t.document_id)
        .group_by(
            t.document_id,
            OutlinerDocument.filename,
            OutlinerDocument.status,
            OutlinerDocument.user_id,
            OutlinerDocument.reviewer_id,
        )
        .order_by(func.max(t.updated_at).desc())
        .limit(limit)
    )
    if start:
        q = q.where(t.day >= start)
    if end:
        q = q.where(t.day <= end)
    if user_id:
        q = q.where(t.user_id == user_id)
    rows = db.execute(q).all()

    ids = {r[3] for r in rows if r[3]} | {r[4] for r in rows if r[4]}
    names: Dict[str, str] = {}
    if ids:
        for uid, name, email in db.execute(select(User.id, User.name, User.email).where(User.id.in_(ids))).all():
            names[uid] = name or email or uid
    return [
        {
            "document_id": doc_id,
            "filename": filename,
            "status": status,
            "annotator": names.get(annotator_id) if annotator_id else None,
            "reviewer": names.get(reviewer_id) if reviewer_id else None,
            "annotation_seconds": int(a or 0),
            "review_seconds": int(r or 0),
            "last_worked_at": last,
        }
        for doc_id, filename, status, annotator_id, reviewer_id, a, r, last in rows
    ]
