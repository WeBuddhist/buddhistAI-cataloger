from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from core.database import Base

ROLE_ANNOTATOR = "annotator"
ROLE_REVIEWER = "reviewer"


class OutlinerActiveTime(Base):
    """Time one person spent working on one document, per day: on screen and in use (idle
    time is not counted). The role says which side of the task it was: the document's
    annotator outlining or fixing, or its reviewer reviewing. Kept per day so the
    Statistics date range counts only the time spent inside it."""

    __tablename__ = "outliner_active_time"

    document_id: Mapped[str] = mapped_column(
        String, ForeignKey("outliner_documents.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[str] = mapped_column(String, ForeignKey("users.id"), primary_key=True, index=True)
    role: Mapped[str] = mapped_column(String, primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True, index=True)
    seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False
    )
