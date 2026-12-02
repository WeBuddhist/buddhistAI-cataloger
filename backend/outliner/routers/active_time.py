"""Time per task: active seconds a document's annotator and reviewer spend on it."""
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from core.database import get_db
from outliner.deps import require_outliner_access
from outliner.repository import active_time as repo
from outliner.repository.document import fetch_document_by_id
from user.models.user import User

from .schemas import (
    ActiveTimeIn,
    ActiveTimeStatsResponse,
    ActiveTimeTurnResponse,
)

router = APIRouter()


def _document_or_404(db: Session, document_id: str):
    document = fetch_document_by_id(db, document_id)
    if not document:
        raise HTTPException(status_code=404, detail="Document not found")
    return document


@router.get("/documents/{document_id}/active-time/turn", response_model=ActiveTimeTurnResponse)
def active_time_turn(
    document_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(require_outliner_access),
):
    """Whether my time on this document counts now, and as which role. Asked when the
    document is opened: an annotator counts while outlining or fixing segments sent back,
    a reviewer while segments wait for a decision; just looking at finished work counts
    nothing."""
    return ActiveTimeTurnResponse(role=repo.turn_role(db, _document_or_404(db, document_id), user.id))


@router.post("/documents/{document_id}/active-time", status_code=204)
def add_active_time(
    document_id: str,
    body: ActiveTimeIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_outliner_access),
):
    """Add a visit's active time (seconds on screen and in use) to my side of the document."""
    role = repo.participant_role(_document_or_404(db, document_id), user.id)
    if role is None:
        raise HTTPException(status_code=403, detail="You are not this document's annotator or reviewer")
    repo.add_seconds(db, document_id, user.id, role, body.seconds)
    db.commit()


@router.get("/dashboard/active-time", response_model=ActiveTimeStatsResponse)
def active_time_stats(
    user_id: Optional[str] = Query(None, description="Only this person's time"),
    start_date: Optional[datetime] = Query(None, description="Start of date range (ISO format)"),
    end_date: Optional[datetime] = Query(None, description="End of date range (ISO format)"),
    db: Session = Depends(get_db),
):
    """Time per task: a summary, per person (outlining and reviewing apart) and per
    document. Averages count finished, fully recorded documents only (see
    ``repo.time_stats``)."""
    start = start_date.date() if start_date else None
    end = end_date.date() if end_date else None
    return ActiveTimeStatsResponse(**repo.time_stats(db, start, end, user_id))
