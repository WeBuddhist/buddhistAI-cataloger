"""Active time per document: whose turn it is, adding a visit's seconds, and totals."""
from datetime import date, datetime
from typing import Any, Dict, List, Optional

from sqlalchemy import and_, func, or_, select, true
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


# A document's part is finished: the annotator has submitted it, the reviewer approved it.
_FINISHED_STATUSES = {ROLE_ANNOTATOR: ("completed", "approved"), ROLE_REVIEWER: ("approved",)}


def recording_since(db: Session) -> Optional[date]:
    """The first day any time was recorded: work before it was never counted."""
    return db.execute(select(func.min(OutlinerActiveTime.day))).scalar()


# Documents up to this many segments count as short, longer ones as long.
SHORT_MAX_SEGMENTS = 10


def _bucket(docs: List[Dict[str, Any]]) -> Dict[str, Any]:
    return {
        "documents": len(docs),
        "avg_seconds": sum(x["seconds"] for x in docs) / len(docs) if docs else None,
    }


def _average(items: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Averages over finished, fully recorded documents: per short and per long document
    (inside each group the sizes are alike, so a plain average is fair), and per segment
    (total time over total segments, so long volumes weigh as much as their size)."""
    fair = [x for x in items if x["finished"] and not x["partly_recorded"]]
    seconds = sum(x["seconds"] for x in fair)
    segments = sum(x["segments"] for x in fair)
    return {
        "finished": sum(1 for x in items if x["finished"]),
        # How many documents the averages are based on.
        "averaged": len(fair),
        "avg_seconds": seconds / len(fair) if fair else None,
        "short": _bucket([x for x in fair if x["segments"] <= SHORT_MAX_SEGMENTS]),
        "long": _bucket([x for x in fair if x["segments"] > SHORT_MAX_SEGMENTS]),
        "avg_segment_seconds": seconds / segments if segments else None,
    }


def _summary_side(items: List[Dict[str, Any]]) -> Dict[str, Any]:
    """One kind of work for the headline: time in the range, who did it, and the averages."""
    return {
        **_average(items),
        "seconds": sum(x["seconds_in_range"] for x in items),
        "people": len({x["user_id"] for x in items}),
    }


def time_stats(
    db: Session,
    start: Optional[date] = None,
    end: Optional[date] = None,
    user_id: Optional[str] = None,
    document_limit: int = 500,
) -> Dict[str, Any]:
    """Time per task for the admin page.

    - Time worked: only the days inside the range.
    - A document's time: its full time, all days (a task is the whole task).
    - Finished in the range: the person's part is done (annotator: submitted; reviewer:
      approved) and the last day they worked on it is inside the range.
    - Averages use finished documents only, and leave out documents that were partly
      done before time recording began (their time would be too low).
    """
    t = OutlinerActiveTime
    in_range = []
    if start:
        in_range.append(t.day >= start)
    if end:
        in_range.append(t.day <= end)
    in_range_cond = and_(*in_range) if in_range else true()

    q = (
        select(
            t.document_id,
            t.user_id,
            t.role,
            func.sum(t.seconds),
            func.coalesce(func.sum(t.seconds).filter(in_range_cond), 0),
            func.max(t.day),
            func.max(t.updated_at),
        )
        .group_by(t.document_id, t.user_id, t.role)
        .having(func.count().filter(in_range_cond) > 0)
    )
    if user_id:
        q = q.where(t.user_id == user_id)
    parts = db.execute(q).all()
    since = recording_since(db)

    doc_ids = list({p[0] for p in parts})
    docs: Dict[str, Any] = {}
    seg_counts: Dict[str, int] = {}
    reviewed_before: set = set()
    if doc_ids:
        for row in db.execute(
            select(
                OutlinerDocument.id,
                OutlinerDocument.filename,
                OutlinerDocument.status,
                OutlinerDocument.user_id,
                OutlinerDocument.reviewer_id,
                OutlinerDocument.created_at,
            ).where(OutlinerDocument.id.in_(doc_ids))
        ).all():
            docs[row[0]] = row
        seg_q = (
            select(
                OutlinerSegment.document_id,
                func.count(),
                func.min(OutlinerSegment.reviewed_at),
            )
            .where(OutlinerSegment.document_id.in_(doc_ids))
            .group_by(OutlinerSegment.document_id)
        )
        for doc_id, n, first_review in db.execute(seg_q).all():
            seg_counts[doc_id] = int(n)
            if since and first_review and first_review.date() < since:
                reviewed_before.add(doc_id)

    def partly_recorded(doc, role: str) -> bool:
        if not since or doc is None:
            return False
        if role == ROLE_ANNOTATOR:
            # Documents are created when a volume is assigned, so this is when outlining began.
            return doc.created_at is not None and doc.created_at.date() < since
        return doc.id in reviewed_before

    def in_window(day: date) -> bool:
        return (start is None or day >= start) and (end is None or day <= end)

    # One entry per (document, person, role).
    items: List[Dict[str, Any]] = []
    for doc_id, uid, role, total, ranged, last_day, last_at in parts:
        doc = docs.get(doc_id)
        status = (doc.status if doc else None) or ""
        items.append(
            {
                "document_id": doc_id,
                "user_id": uid,
                "role": role,
                "seconds": int(total or 0),
                "seconds_in_range": int(ranged or 0),
                "segments": seg_counts.get(doc_id, 0),
                "finished": status in _FINISHED_STATUSES.get(role, ()) and in_window(last_day),
                "partly_recorded": partly_recorded(doc, role),
                "last_at": last_at,
            }
        )

    user_ids = {x["user_id"] for x in items}
    for d in docs.values():
        user_ids.update(u for u in (d.user_id, d.reviewer_id) if u)
    names: Dict[str, str] = {}
    if user_ids:
        for uid, name, email in db.execute(
            select(User.id, User.name, User.email).where(User.id.in_(user_ids))
        ).all():
            names[uid] = name or email or uid

    # People: one row per (person, role).
    groups: Dict[tuple, List[Dict[str, Any]]] = {}
    for x in items:
        groups.setdefault((x["user_id"], x["role"]), []).append(x)
    people = []
    for (uid, role), mine in groups.items():
        people.append(
            {
                "user_id": uid,
                "name": names.get(uid, uid),
                "role": role,
                "documents": len(mine),
                "seconds": sum(x["seconds_in_range"] for x in mine),
                **_average(mine),
            }
        )

    # Documents: each side's full time, most recently worked first.
    by_doc: Dict[str, Dict[str, Any]] = {}
    for x in sorted(items, key=lambda x: x["last_at"], reverse=True):
        doc = docs.get(x["document_id"])
        row = by_doc.setdefault(
            x["document_id"],
            {
                "document_id": x["document_id"],
                "filename": doc.filename if doc else None,
                "status": doc.status if doc else None,
                "segments": x["segments"],
                "annotator": names.get(doc.user_id) if doc and doc.user_id else None,
                "reviewer": names.get(doc.reviewer_id) if doc and doc.reviewer_id else None,
                "annotation_seconds": 0,
                "review_seconds": 0,
                "annotation_finished": False,
                "review_finished": False,
                "annotation_partly_recorded": False,
                "review_partly_recorded": False,
                "last_worked_at": x["last_at"],
            },
        )
        side = "annotation" if x["role"] == ROLE_ANNOTATOR else "review"
        row[f"{side}_seconds"] += x["seconds"]
        row[f"{side}_finished"] = row[f"{side}_finished"] or x["finished"]
        row[f"{side}_partly_recorded"] = row[f"{side}_partly_recorded"] or x["partly_recorded"]
    documents = list(by_doc.values())

    return {
        "recording_since": since,
        "summary": {
            "seconds": sum(x["seconds_in_range"] for x in items),
            "documents": len(by_doc),
            "annotation": _summary_side([x for x in items if x["role"] == ROLE_ANNOTATOR]),
            "review": _summary_side([x for x in items if x["role"] == ROLE_REVIEWER]),
        },
        "people": people,
        "documents": documents[:document_limit],
        "documents_total": len(documents),
    }
