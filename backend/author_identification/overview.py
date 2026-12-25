"""The admins' overview: how far each batch is, and each person's work."""
from __future__ import annotations

import logging
import threading
from dataclasses import dataclass
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from typing import Any

from sqlalchemy import func, select, text, tuple_
from sqlalchemy.orm import Session

from author_identification import client, work
from author_identification import repository as repo
from author_identification.client import EditionsApiError
from author_identification.deps import AUTHOR_IDENTIFICATION_PERMISSION, author_identification_role
from author_identification.models import AuthorActiveTime, AuthorAnswer, AuthorAssignment, AuthorDuplicateReport
from author_identification.schemas import (
    AnnotatorTaskOut,
    AnnotatorTasksOut,
    AnswerOut,
    BatchProgressOut,
    OverviewOut,
    PersonProgressOut,
    TaskListOut,
    TaskRowOut,
    WorkTotalsOut,
)
from user.models.user import User

logger = logging.getLogger(__name__)

# A text: BDRC's batch and item ids.
Key = tuple[str, int]

# BDRC statuses of a text that has an answer there.
_DONE_AT_BDRC = ("annotated", "reviewed")

# Per person, over all batches: texts handed out (finished or not), their current answers
# (persons given, or skipped), time on texts, and when they last did anything. A text's
# current answer is its newest one, whoever gave it. In a period: texts handed out in it,
# answers given in it, and time on texts worked on in it; in_progress is always what they
# hold now, and last_activity is over all time.
_PEOPLE = text(
    """
    WITH current AS (
        SELECT DISTINCT ON (batch_id, item_id) batch_id, item_id, user_id, person_answer, text_rejected, decided_at
        FROM author_identification_answers
        ORDER BY batch_id, item_id, created_at DESC
    ),
    given AS (
        SELECT user_id,
               count(*) FILTER (WHERE assigned_at >= :since AND assigned_at < :until) AS given,
               count(*) FILTER (WHERE completed_at IS NULL) AS in_progress,
               max(assigned_at) AS last_given
        FROM author_identification_assignments GROUP BY user_id
    ),
    answered AS (
        SELECT user_id,
               count(*) FILTER (WHERE in_period AND NOT text_rejected AND person_answer IS DISTINCT FROM 'unknown') AS answered,
               count(*) FILTER (WHERE in_period AND (text_rejected OR person_answer = 'unknown')) AS skipped,
               max(decided_at) AS last_answer
        FROM (SELECT *, decided_at >= :since AND decided_at < :until AS in_period FROM current) c
        GROUP BY user_id
    ),
    spent AS (
        SELECT user_id, sum(seconds) FILTER (WHERE updated_at >= :since AND updated_at < :until) AS seconds,
               max(updated_at) AS last_seen
        FROM author_identification_active_time GROUP BY user_id
    )
    SELECT u.id AS user_id,
           coalesce(g.given, 0) AS given, coalesce(g.in_progress, 0) AS in_progress,
           coalesce(a.answered, 0) AS answered, coalesce(a.skipped, 0) AS skipped,
           coalesce(s.seconds, 0) AS seconds,
           greatest(g.last_given, a.last_answer, s.last_seen) AS last_activity
    FROM users u
    LEFT JOIN given g ON g.user_id = u.id
    LEFT JOIN answered a ON a.user_id = u.id
    LEFT JOIN spent s ON s.user_id = u.id
    WHERE g.user_id IS NOT NULL OR a.user_id IS NOT NULL OR s.user_id IS NOT NULL
       OR u.permissions::text LIKE :permission
    """
)


# Each text's current answer that was skipped, by why.
_SKIPPED = text(
    """
    SELECT CASE WHEN text_rejected THEN coalesce(reject_reason, 'text_not_clean')
                WHEN data->>'unknown_reason' = 'not_known' THEN 'author_not_known'
                WHEN data->>'unknown_reason' = 'not_found' THEN 'author_not_found'
                ELSE 'author_unknown' END AS reason,
           count(*) AS n
    FROM (
        SELECT DISTINCT ON (batch_id, item_id) text_rejected, reject_reason, person_answer, data
        FROM author_identification_answers
        ORDER BY batch_id, item_id, created_at DESC
    ) current
    WHERE text_rejected OR person_answer = 'unknown'
    GROUP BY 1
    """
)


def _skipped(db: Session) -> dict[str, int]:
    # author_unknown: "I don't know" given before it was split in two (no data.unknown_reason).
    counts = {"author_not_known": 0, "author_not_found": 0, "author_unknown": 0, "text_not_clean": 0, "text_not_cropped": 0}
    for reason, n in db.execute(_SKIPPED).all():
        counts[reason] = counts.get(reason, 0) + n
    return counts


def _duplicates(db: Session) -> dict[str, int]:
    rows = dict(db.execute(
        select(AuthorDuplicateReport.decision, func.count()).group_by(AuthorDuplicateReport.decision)
    ).all())
    return {"to_check": rows.get(None, 0), "same": rows.get("same", 0), "different": rows.get("different", 0)}


def _batches(db: Session) -> tuple[list[BatchProgressOut], str | None]:
    """Every batch at BDRC, oldest first, with the texts handed out of each here; when BDRC
    can't be reached, why."""
    try:
        listed: list[dict[str, Any]] = client.list_batches()
    except EditionsApiError as exc:
        logger.warning("author identification overview: batches from BDRC failed: %s", exc)
        return [], str(exc)
    handed_out = dict(db.execute(
        select(AuthorAssignment.batch_id, func.count()).group_by(AuthorAssignment.batch_id)
    ).all())
    rows = []
    for b in listed:
        batch_id = str(b.get("batch_id"))
        counts: dict[str, Any] = b.get("status_counts") or {}
        rows.append(BatchProgressOut(
            batch_id=batch_id,
            note=b.get("note"),
            created_at=b.get("created_at"),
            total=int(b.get("n_items") or sum(counts.values())),
            done=sum(int(counts.get(s) or 0) for s in _DONE_AT_BDRC),
            handed_out=handed_out.get(batch_id, 0),
        ))
    rows.sort(key=lambda r: ((r.created_at or datetime.max).isoformat(), r.batch_id))
    return rows, None


# No period: from the start of time to the end of it.
_ALL_TIME = (datetime(1970, 1, 1), datetime(9999, 1, 1))


def people(db: Session, since: datetime | None = None, until: datetime | None = None) -> list[PersonProgressOut]:
    """Everyone with access or work, the busiest first; counts within [since, until)."""
    rows = db.execute(_PEOPLE, {
        "permission": f"%{AUTHOR_IDENTIFICATION_PERMISSION}%",
        "since": since or _ALL_TIME[0],
        "until": until or _ALL_TIME[1],
    }).mappings().all()
    users = {u.id: u for u in db.query(User).filter(User.id.in_([r["user_id"] for r in rows])).all()} if rows else {}
    result = [
        PersonProgressOut(
            user_id=r["user_id"],
            name=users[r["user_id"]].name if r["user_id"] in users else None,
            email=users[r["user_id"]].email if r["user_id"] in users else "",
            picture=users[r["user_id"]].picture if r["user_id"] in users else None,
            role=author_identification_role(users[r["user_id"]]) if r["user_id"] in users else "annotator",
            given=r["given"] or 0,
            in_progress=r["in_progress"],
            answered=r["answered"],
            skipped=r["skipped"],
            minutes=round((r["seconds"] or 0) / 60),
            last_activity=r["last_activity"],
        )
        for r in rows
    ]
    # Busiest first; those who haven't started yet at the end, by name.
    # (datetime.min.timestamp() raises, so no activity sorts last with +inf instead.)
    result.sort(key=lambda p: (
        -(p.answered + p.skipped + p.in_progress),
        -p.last_activity.timestamp() if p.last_activity else float("inf"),
        (p.name or p.email).lower(),
    ))
    return result


def _status(answer: AuthorAnswer | None) -> str:
    if answer is None:
        return "in_progress"
    return "skipped" if answer.text_rejected or answer.person_answer == "unknown" else "answered"


def _own_answers(db: Session, user_id: str) -> dict[Key, AuthorAnswer]:
    """This person's newest answer on each text they answered."""
    mine: dict[Key, AuthorAnswer] = {}
    for a in db.scalars(select(AuthorAnswer).where(AuthorAnswer.user_id == user_id).order_by(*repo.NEWEST_FIRST)):
        mine.setdefault((a.batch_id, a.item_id), a)
    return mine


def _answered_by(db: Session, keys: list[Key]) -> dict[Key, str]:
    """Who gave each text's current (newest) answer."""
    by: dict[Key, str] = {}
    if keys:
        for batch_id, item_id, user_id in db.execute(
            select(AuthorAnswer.batch_id, AuthorAnswer.item_id, AuthorAnswer.user_id)
            .where(tuple_(AuthorAnswer.batch_id, AuthorAnswer.item_id).in_(keys))
            .order_by(*repo.NEWEST_FIRST)
        ).all():
            by.setdefault((batch_id, item_id), user_id)
    return by


def _time_on(db: Session, user_id: str) -> dict[Key, AuthorActiveTime]:
    rows = db.scalars(select(AuthorActiveTime).where(AuthorActiveTime.user_id == user_id))
    return {(t.batch_id, t.item_id): t for t in rows}


def _bdrc_items(batch_ids: set[str]) -> tuple[dict[str, dict[int, dict[str, Any]]], str | None]:
    """BDRC's items of these batches, by item id; when BDRC can't be reached, none and why."""
    try:
        return {b: {row["item_id"]: row for row in work.batch_items(b)} for b in batch_ids}, None
    except EditionsApiError as exc:
        logger.warning("author identification annotator tasks: items from BDRC failed: %s", exc)
        return {}, str(exc)


def person_tasks(db: Session, user: User) -> AnnotatorTasksOut:
    """Every text handed to this person or answered by them, the most recent first, with
    their newest answer, their time on it, and BDRC's item (one BDRC listing per batch)."""
    assigned = {(a.batch_id, a.item_id): a for a in repo.user_assignments(db, user.id)}
    mine = _own_answers(db, user.id)
    keys = set(assigned) | set(mine)
    answered_by = _answered_by(db, list(mine))
    time_on = _time_on(db, user.id)
    items, bdrc_error = _bdrc_items({b for b, _ in keys})

    tasks = []
    for key in keys:
        a, answer, spent_on = assigned.get(key), mine.get(key), time_on.get(key)
        item = items.get(key[0], {}).get(key[1])
        times = [t for t in (a and a.assigned_at, answer and answer.decided_at, spent_on and spent_on.updated_at) if t]
        tasks.append(AnnotatorTaskOut(
            batch_id=key[0],
            item_id=key[1],
            edition_id=(a and a.edition_id) or (answer and answer.edition_id) or (item or {}).get("edition_id"),
            status=_status(answer),
            assigned_at=a.assigned_at if a else None,
            completed_at=a.completed_at if a else None,
            answer=AnswerOut.model_validate(answer) if answer else None,
            replaced=answer is not None and answered_by.get(key) != user.id,
            seconds=spent_on.seconds if spent_on else 0,
            last_activity=max(times) if times else None,
            item=item,
        ))
    tasks.sort(key=lambda t: (t.last_activity or datetime.min, t.batch_id, t.item_id), reverse=True)
    return AnnotatorTasksOut(
        user_id=user.id,
        name=user.name,
        email=user.email,
        picture=user.picture,
        role=author_identification_role(user),
        tasks=tasks,
        bdrc_error=bdrc_error,
    )


def overview(db: Session) -> OverviewOut:
    everyone = people(db)
    batches, batch_error = _batches(db)
    return OverviewOut(
        batches=batches,
        batch_error=batch_error,
        skipped_by_reason=_skipped(db),
        duplicates=_duplicates(db),
        totals=WorkTotalsOut(
            handed_out=sum(p.given for p in everyone),
            in_progress=sum(p.in_progress for p in everyone),
            answered=sum(p.answered for p in everyone),
            skipped=sum(p.skipped for p in everyone),
            minutes=sum(p.minutes for p in everyone),
        ),
        working=sum(1 for p in everyone if p.given + p.answered + p.skipped > 0),
        people=len(everyone),
    )



# Every text's batch, title and BDRC status, by item ID; read from BDRC at most every few minutes.
_INDEX_TTL_S = 300
_PAGE = 100
_index: dict[str, Any] = {"at": 0.0, "items": {}}
_index_lock = threading.Lock()


@dataclass
class TaskFilters:
    """The Tasks list's search, filters and order; empty = all."""

    q: str = ""
    batch: str = ""
    status: str = ""     # open / in_progress / answered / skipped
    answer: str = ""     # bdrc / not_in_bdrc / unknown / rejected / none
    person: str = ""     # a user id: gave the current answer, or holds the text
    sort: str = "id"     # id / id_desc / latest (newest answer first)


@dataclass
class _Task:
    item: dict[str, Any]
    answer: AuthorAnswer | None
    holder: str | None
    status: str
    kind: str


def all_tasks(db: Session, f: TaskFilters, offset: int, limit: int) -> TaskListOut:
    """Every text of every batch, by item ID (BDRC's, unique across batches), with its current
    answer here and who gave it, or who holds it; searched, filtered and sorted."""
    current: dict[Key, AuthorAnswer] = {}
    for a in db.scalars(select(AuthorAnswer).order_by(*repo.NEWEST_FIRST)):
        current.setdefault((a.batch_id, a.item_id), a)
    holding = {(a.batch_id, a.item_id): a.user_id for a in db.scalars(
        select(AuthorAssignment).where(AuthorAssignment.completed_at.is_(None)))}
    tasks = [_task(it, current, holding) for it in _items_index().values()]
    people = {t.answer.user_id for t in tasks if t.answer} | {t.holder for t in tasks if t.holder}
    batches = sorted({t.item["batch_id"] for t in tasks}, key=lambda b: min(
        t.item["item_id"] for t in tasks if t.item["batch_id"] == b))

    tasks = [t for t in tasks if _matches(t, f)]
    _sort(tasks, f.sort)
    page = tasks[offset:offset + limit]
    names = _user_names(db, people)
    return TaskListOut(
        total=len(tasks),
        rows=[TaskRowOut(
            batch_id=t.item["batch_id"],
            item_id=t.item["item_id"],
            title=t.item["title"],
            status=t.status,
            answer=AnswerOut.model_validate(t.answer) if t.answer else None,
            answered_by=names.get(t.answer.user_id) if t.answer else None,
            assigned_to=names.get(t.holder) if t.holder and not t.answer else None,
        ) for t in page],
        ids=[f"{t.item['batch_id']}/{t.item['item_id']}" for t in tasks],
        batches=batches,
        people=sorted(({"user_id": u, "name": names.get(u, u)} for u in people), key=lambda p: p["name"].lower()),
    )


def _task(it: dict[str, Any], current: dict[Key, AuthorAnswer], holding: dict[Key, str]) -> _Task:
    key = (it["batch_id"], it["item_id"])
    answer, holder = current.get(key), holding.get(key)
    if answer:
        status = _status(answer)
    elif holder:
        status = "in_progress"
    else:
        status = "answered" if it["status"] in _DONE_AT_BDRC else "open"
    if answer is None:
        kind = "none"
    elif answer.text_rejected:
        kind = "rejected"
    else:
        kind = answer.person_answer or "none"
    return _Task(item=it, answer=answer, holder=None if answer else holder, status=status, kind=kind)


def _matches(t: _Task, f: TaskFilters) -> bool:
    q = f.q.strip().lstrip("#").strip()
    if q.isdigit() and t.item["item_id"] != int(q):
        return False
    if q and not q.isdigit():
        low = q.lower()
        if low not in (t.item["title"] or "").lower() and low not in t.item["batch_id"].lower():
            return False
    who = t.answer.user_id if t.answer else t.holder
    return ((not f.batch or t.item["batch_id"] == f.batch)
            and (not f.status or t.status == f.status)
            and (not f.answer or t.kind == f.answer)
            and (not f.person or who == f.person))


def _sort(tasks: list[_Task], sort: str) -> None:
    tasks.sort(key=lambda t: t.item["item_id"], reverse=sort == "id_desc")
    if sort == "latest":
        # Newest answer first; texts without an answer after, by item ID.
        tasks.sort(key=lambda t: t.answer.decided_at if t.answer else datetime.min, reverse=True)


def _keys(items: list[dict[str, Any]]) -> list[Key]:
    return [(it["batch_id"], it["item_id"]) for it in items]


def _user_names(db: Session, user_ids: set[str]) -> dict[str, str]:
    if not user_ids:
        return {}
    rows = db.execute(select(User.id, User.name, User.email).where(User.id.in_(user_ids))).all()
    return {uid: name or email for uid, name, email in rows}


def _items_index() -> dict[int, dict[str, Any]]:
    with _index_lock:
        if time.monotonic() - _index["at"] < _INDEX_TTL_S:
            return _index["items"]
        # BDRC takes about a second a call, however small: read every page of every batch at once.
        pages = [(b["batch_id"], offset) for b in client.list_batches()
                 for offset in range(0, max(1, b.get("n_items") or 0), _PAGE)]
        with ThreadPoolExecutor(max_workers=min(16, len(pages))) as pool:
            lists = list(pool.map(lambda p: (p[0], _page(*p)), pages))
        items: dict[int, dict[str, Any]] = {}
        for batch_id, batch_items in lists:
            for it in batch_items:
                items[it["item_id"]] = {
                    "batch_id": batch_id,
                    "item_id": it["item_id"],
                    "title": (it.get("edition") or {}).get("title_bo"),
                    "status": it.get("status") or "open",
                }
        _index.update(at=time.monotonic(), items=items)
        return items


def _page(batch_id: str, offset: int) -> list[dict[str, Any]]:
    return client.list_items(batch_id, offset=offset, limit=_PAGE).get("items", [])
