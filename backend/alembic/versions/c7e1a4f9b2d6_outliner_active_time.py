"""Outliner active time

outliner_active_time: seconds a document's annotator or reviewer spent working on it
(on screen and in use), per day, for time-per-task figures.

Revision ID: c7e1a4f9b2d6
Revises: b5d2f8a1c3e7
Create Date: 2026-12-02

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c7e1a4f9b2d6"
down_revision: Union[str, None] = "b5d2f8a1c3e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "outliner_active_time",
        sa.Column(
            "document_id",
            sa.String(),
            sa.ForeignKey("outliner_documents.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("user_id", sa.String(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("role", sa.String(), primary_key=True),
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("seconds", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_outliner_active_time_user_id", "outliner_active_time", ["user_id"])
    op.create_index("ix_outliner_active_time_day", "outliner_active_time", ["day"])


def downgrade() -> None:
    op.drop_index("ix_outliner_active_time_day", table_name="outliner_active_time")
    op.drop_index("ix_outliner_active_time_user_id", table_name="outliner_active_time")
    op.drop_table("outliner_active_time")
