from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator

Role = Literal["annotator", "reviewer", "admin"]

# A person's role in the text, as BDRC's editions API takes it (GET /editions/roles):
# main author, commentator, tertön, transcriber of teachings, giver of oral teachings, or
# "other" with role_other in the annotator's words.
PERSON_ROLES = ("R0ER0019", "R0ER0014", "R0ER0025", "R0ER0024", "R0ER0032", "other")
MAIN_AUTHOR = "R0ER0019"
# Why "I don't know", in data.unknown_reason (sent to BDRC as is): nobody knows who wrote the
# text, or the annotator couldn't find the author. Answers from before have none.
UNKNOWN_REASONS = ("not_known", "not_found")


class MeOut(BaseModel):
    access: bool
    role: Role


class MemberOut(BaseModel):
    """A Cataloger account as Author Identification's Users page shows it."""

    id: str
    name: str | None
    email: str
    picture: str | None
    created_at: datetime | None
    access: bool
    role: Role


class MemberPageOut(BaseModel):
    users: list[MemberOut]
    has_next: bool


class MemberUpdateIn(BaseModel):
    # Either or both; a field left out is not changed.
    access: bool | None = None
    role: Role | None = None


def _blank(s: str | None) -> bool:
    return s is None or not s.strip()


MAX_PERSONS = 20  # as BDRC's editions API


class PersonIn(BaseModel):
    """One person of the text, in a role: in BDRC (``p_id``) or not (``name_bo``)."""

    model_config = ConfigDict(extra="forbid")

    person_answer: Literal["bdrc", "not_in_bdrc"]
    p_id: str | None = Field(None, pattern=r"^P[A-Za-z0-9_]{1,40}$")
    name_bo: str | None = None
    # BDRC's role code, or "other" with the role in the annotator's words.
    role: Literal[PERSON_ROLES] = MAIN_AUTHOR  # type: ignore[valid-type]
    role_other: str | None = None
    # How sure the annotator is of this person, 1 to 5.
    confidence: int | None = Field(None, ge=1, le=5)
    # The BDRC person's name, to show the answer here without asking BDRC; not sent.
    person_name: str | None = None

    @model_validator(mode="after")
    def _combinations(self) -> "PersonIn":
        if self.person_answer == "bdrc" and _blank(self.p_id):
            raise ValueError("A BDRC person needs its person ID (p_id).")
        if self.person_answer == "bdrc" and not _blank(self.name_bo):
            raise ValueError("name_bo is only given for a person not in BDRC.")
        if self.person_answer == "not_in_bdrc" and (not _blank(self.p_id) or _blank(self.name_bo)):
            raise ValueError("A person not in BDRC has a name (name_bo) and no p_id.")
        if self.role == "other" and _blank(self.role_other):
            raise ValueError('With role "other", say which role (role_other).')
        if self.role != "other" and not _blank(self.role_other):
            raise ValueError('role_other is only given with role "other".')
        return self

    def key(self) -> tuple[str, str, str]:
        """Who, in which role: the same person may not be twice in one role. As BDRC's API,
        "other" roles differ by role_other (lotsawa and compiler are both sent as "other")."""
        who = self.p_id if self.person_answer == "bdrc" else (self.name_bo or "").strip()
        return (who or "", self.role, (self.role_other or "").strip())


class SkippedName(BaseModel):
    """A name found in the text that the annotator looked at and did not add: they couldn't find
    who it is. In data.skipped_names (sent to BDRC as is), next to the persons, where "I don't
    know" can't be, with the same word as data.unknown_reason."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=500)
    reason: Literal["not_found"]


_SKIPPED_NAMES = TypeAdapter(list[SkippedName])


class AnswerIn(BaseModel):
    """An answer as the browser sends it: the persons of the text, each in a role ("I don't
    know" or a rejected text have none). Who answered is not part of it: the backend adds the
    logged-in user. The combinations BDRC refuses are refused here too, so a wrong one is told
    to the annotator at once instead of failing later when it is sent."""

    model_config = ConfigDict(extra="forbid")

    # The text the item is about, kept with the answer (BDRC's item has it too).
    edition_id: str | None = Field(None, pattern=r"^[A-Za-z0-9._-]{1,80}$")
    persons: list[PersonIn] = Field(default_factory=list, max_length=MAX_PERSONS)
    # Only "unknown" ("I don't know"), with no persons.
    person_answer: Literal["unknown"] | None = None
    confidence: int | None = Field(None, ge=1, le=5)
    note: str | None = None
    text_rejected: bool = False
    reject_reason: str | None = None
    data: dict = Field(default_factory=dict)

    @model_validator(mode="after")
    def _combinations(self) -> "AnswerIn":
        if self.person_answer == "unknown" and self.persons:
            raise ValueError('"I don\'t know" comes without persons.')
        unknown_reason = self.data.get("unknown_reason")
        if unknown_reason is not None and self.person_answer != "unknown":
            raise ValueError('data.unknown_reason is only given with "I don\'t know".')
        if unknown_reason is not None and unknown_reason not in UNKNOWN_REASONS:
            raise ValueError(f"data.unknown_reason is one of {', '.join(UNKNOWN_REASONS)}.")
        if "skipped_names" in self.data:
            _SKIPPED_NAMES.validate_python(self.data["skipped_names"])
        if self.text_rejected and _blank(self.reject_reason):
            raise ValueError("A rejected text needs a reason.")
        if not self.text_rejected and not _blank(self.reject_reason):
            raise ValueError("A reason is only given when the text is rejected.")
        if not self.text_rejected and self.person_answer is None and not self.persons:
            raise ValueError("Give at least one person, say you don't know, or reject the text.")
        if any(p.confidence is None for p in self.persons) and self.confidence is None:
            raise ValueError("Say how sure you are (confidence), for each person or for all.")
        keys = [p.key() for p in self.persons]
        if len(set(keys)) != len(keys):
            raise ValueError("The same person is given twice in the same role.")
        return self


class AnswerOut(BaseModel):
    """An answer as saved here, with how far it is on its way to BDRC."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    batch_id: str
    item_id: int
    edition_id: str | None
    user_id: str
    role: str
    person_answer: str | None
    p_id: str | None
    name_bo: str | None
    confidence: int | None
    note: str | None
    text_rejected: bool
    reject_reason: str | None
    # The persons as answered (the columns above repeat the first one).
    persons: list[dict]
    data: dict
    decided_at: datetime
    # pending (waiting to be sent) / running / succeeded (BDRC has it) / failed (BDRC
    # refused it; see last_error) / superseded (a newer answer replaced it before sending)
    sync_state: str
    sync_attempts: int
    last_error: str | None
    synced_at: datetime | None


class AnswerByOut(AnswerOut):
    """A saved answer with who gave it, for the admins' history of a text."""

    user_name: str | None = None
    user_email: str | None = None


class ActiveTimeIn(BaseModel):
    # One visit's active time; a long idle tab is not counted by the browser.
    seconds: int = Field(ge=1, le=6 * 3600)


class SyncHealthOut(BaseModel):
    counts: dict[str, int]
    failed: list[AnswerOut]


class TaskRowOut(BaseModel):
    """One text of any batch, as the admins' Tasks list shows it."""

    batch_id: str
    item_id: int
    title: str | None
    # open: not handed to anyone yet; in_progress: handed out, no answer yet; answered:
    # persons given; skipped: "I don't know" or a rejected text. An answer given at BDRC
    # directly, not here, reads as answered with no answer.
    status: Literal["open", "in_progress", "answered", "skipped"]
    # The text's current (newest) answer saved here, and who gave it.
    answer: AnswerOut | None
    answered_by: str | None
    # Who holds it, while in progress.
    assigned_to: str | None


class TaskPersonOut(BaseModel):
    user_id: str
    name: str


class TaskListOut(BaseModel):
    total: int
    rows: list[TaskRowOut]
    # Every matching text in order ("batch/item"), not just this page: Previous / Next on a text
    # go through all of them.
    ids: list[str]
    # For the filters: every batch, and everyone who gave a current answer or holds a text.
    batches: list[str]
    people: list[TaskPersonOut]


class MyTextOut(BaseModel):
    """One of my texts: who holds it here, and BDRC's item (null if BDRC no longer lists it)."""

    batch_id: str
    item_id: int
    assigned_at: datetime
    completed_at: datetime | None
    item: dict | None
    answer: AnswerOut | None = None


class ClaimOut(BaseModel):
    claimed: int


class ReportedPerson(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(pattern=r"^P[A-Za-z0-9_]{1,40}$")
    name: str | None = Field(None, max_length=500)
    dates: str | None = Field(None, max_length=200)


class DuplicateIn(BaseModel):
    """A report that two BDRC persons are one, noticed on a text."""

    model_config = ConfigDict(extra="forbid")

    batch_id: str = Field(pattern=r"^[A-Za-z0-9._-]{1,80}$")
    item_id: int = Field(ge=1)
    text_title: str | None = Field(None, max_length=2000)
    person: ReportedPerson
    other: ReportedPerson
    reason: str = Field(min_length=1, max_length=4000)

    @model_validator(mode="after")
    def _two_persons(self) -> "DuplicateIn":
        if self.person.id == self.other.id:
            raise ValueError("Report two different persons.")
        if _blank(self.reason):
            raise ValueError("Say why they are the same person.")
        return self


class DecisionIn(BaseModel):
    """An admin's decision on a report; null opens it again."""

    model_config = ConfigDict(extra="forbid")

    decision: Literal["same", "different"] | None
    note: str = Field("", max_length=4000)


class DuplicateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    batch_id: str
    item_id: int
    text_title: str | None
    user_id: str
    reporter_name: str | None = None
    person_id: str
    person_name: str | None
    person_dates: str | None
    other_id: str
    other_name: str | None
    other_dates: str | None
    reason: str
    decision: str | None
    decision_note: str | None
    decided_by: str | None
    decided_by_name: str | None = None
    decided_at: datetime | None
    created_at: datetime
    # Reported by the person asking: they may take it back while it is not decided.
    mine: bool = False


class BatchProgressOut(BaseModel):
    """One batch: BDRC's counts (total, and done = annotated or reviewed there), and the
    texts this tool has handed out of it."""

    batch_id: str
    note: str | None = None
    created_at: datetime | None = None
    total: int
    done: int
    handed_out: int


class WorkTotalsOut(BaseModel):
    """Our own counts, over all batches: texts handed out and how far they are."""

    handed_out: int
    in_progress: int
    answered: int
    skipped: int
    minutes: int


class PersonProgressOut(BaseModel):
    """One person's work, over all batches."""

    user_id: str
    name: str | None
    email: str
    picture: str | None
    role: str
    # Texts handed out to them (all time), and those not answered yet.
    given: int
    in_progress: int
    # Their current answers: with persons, or skipped ("I don't know" or a rejected text).
    answered: int
    skipped: int
    minutes: int
    last_activity: datetime | None


class AnnotatorTaskOut(BaseModel):
    """One text a person was handed or answered, as the admins see it."""

    batch_id: str
    item_id: int
    edition_id: str | None
    # in_progress: handed to them, no answer from them yet; answered: they gave persons;
    # skipped: their answer was "I don't know" or a rejected text.
    status: Literal["in_progress", "answered", "skipped"]
    # When it was handed to them and when they finished it; null if it was never handed to
    # them (an admin answering a text held by someone else).
    assigned_at: datetime | None
    completed_at: datetime | None
    # Their newest answer on the text, or null while in progress.
    answer: AnswerOut | None
    # Someone else answered the text after them: their answer is no longer the text's.
    replaced: bool
    # Their time on the text, in seconds.
    seconds: int
    # The newest of: handed out, answered, time on it.
    last_activity: datetime | None
    # BDRC's item (title, edition, ...); null when BDRC no longer lists it or can't be reached.
    item: dict | None


class AnnotatorTasksOut(BaseModel):
    """A person's texts, the most recent first."""

    user_id: str
    name: str | None
    email: str
    picture: str | None
    role: str
    tasks: list[AnnotatorTaskOut]
    # Why the texts come without BDRC's items, when BDRC can't be reached.
    bdrc_error: str | None = None


class OverviewOut(BaseModel):
    # Oldest first. Empty, with the reason in batch_error, when BDRC can't be reached.
    batches: list[BatchProgressOut]
    batch_error: str | None = None
    # Current answers skipped, per reason: author_not_known, author_not_found, author_unknown
    # (before the split), text_not_clean, text_not_cropped.
    skipped_by_reason: dict[str, int]
    # Duplicate reports: to_check (no decision yet), same, different.
    duplicates: dict[str, int]
    totals: WorkTotalsOut
    # People with access or work, and those of them who have started.
    people: int
    working: int
