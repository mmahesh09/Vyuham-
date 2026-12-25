"""POST /ask: a plain-English question -> answer sentence + chart.

Claude reads the question when AI is set up (app/ask_ai.py); the rule-based parser (app/ask.py) answers
when it isn't, when the organization's AI credits are used up, or when Claude's plan doesn't check out.
`answered_by` says which one answered, and `ai_note` says why the rules were used instead of Claude.
"""

import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.governance import connect_as, governed_copies, member_access
from app.analytics.semantic import ask_vocabulary
from app.ai import AiError, AiUnavailable, ai_enabled
from app.ask import Parsed, phrase_words, parse_question, suggestions
from app.ask_agent import answer as agent_answer
from app.ask_ai import AskPlanError, ai_parse
from app.config import get_settings
from app.db import get_db
from app.insights import chart_insight
from app.models import Dataset, WorkspaceMember
from app.product_analytics import track
from app.routers.datasets import CAN_UPLOAD
from app.query import QueryError, connect
from app.schemas import InsightOut
from app.security import current_membership
from app.work import answer_work

log = logging.getLogger("app.ask")
router = APIRouter(prefix="/ask", tags=["ask"])


class AskIn(BaseModel):
    question: str = Field(min_length=2, max_length=300)


class AnswerCheck(BaseModel):
    metric: str
    shown: float  # what the bars in the chart add up to
    total: float  # the same measure over every row the answer used
    groups_shown: int
    limited: bool  # a top/bottom N answer, so shown can be less than total


class AnswerWork(BaseModel):
    """How the answer was worked out, read off the query that ran, so it can be checked by hand."""

    steps: list[str]
    rows_used: int
    rows_total: int
    left_out: list[str] = Field(default_factory=list)
    check: AnswerCheck | None = None
    row_filters: list[dict] = Field(default_factory=list)  # for GET /datasets/{id}/rows?filters=


class AskOut(BaseModel):
    answered: bool
    question: str
    spec: dict | None = None
    rows: list[dict] = Field(default_factory=list)
    insight: InsightOut | None = None
    dataset_id: str | None = None
    dataset_name: str | None = None
    understood: list[str] = Field(default_factory=list)
    date_from: str | None = None
    date_to: str | None = None
    message: str | None = None
    suggestions: list[str] = Field(default_factory=list)
    work: AnswerWork | None = None
    answered_by: Literal["ai", "rules"] | None = None
    ai_action_id: str | None = None  # for POST /ai/actions/{id}/outcome (was the reading right?)
    ai_note: str | None = None  # why keyword matching answered instead of Claude


def _rows(db: Session, member: WorkspaceMember) -> list[Dataset]:
    return list(db.scalars(select(Dataset).where(Dataset.workspace_id == member.workspace_id).order_by(Dataset.created_at.desc())))


def _datasets(db: Session, member: WorkspaceMember) -> list[Dataset]:
    return governed_copies(_rows(db, member), member_access(db, member))


RULES_NOTE = "This was answered by keyword matching"


@router.get("/suggestions", response_model=list[str])
def ask_suggestions(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    return suggestions(_datasets(db, member))


@router.post("", response_model=AskOut)
def ask(body: AskIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    question = body.question.strip()
    rows = _rows(db, member)
    datasets = governed_copies(rows, member_access(db, member))
    if not datasets:
        return AskOut(answered=False, question=question, message="Add a dataset first, then ask about it.")
    vocabulary = ask_vocabulary(db, member.workspace_id, phrase_words)
    con = connect_as(db, member, datasets)
    try:
        parsed: Parsed | None = None
        answered_by, action_id, note = "rules", None, None
        if ai_enabled():
            try:
                a = ai_parse(db, member, question, rows, datasets, con, vocabulary)
                action_id = a.action.id
                if a.parsed is None:
                    track("question_asked", {"answered": False, "answered_by": "ai", "question_length": len(question)})
                    return AskOut(answered=False, question=question, message=a.reason, suggestions=suggestions(datasets),
                                  answered_by="ai", ai_action_id=action_id)
                parsed, answered_by = a.parsed, "ai"
            except AskPlanError as e:
                log.info("ask: AI plan failed the check twice: %s", e)
                note = f"{RULES_NOTE}: the AI's reading didn't match your data."
            except (AiError, AiUnavailable):
                note = f"{RULES_NOTE}: the AI service couldn't answer just now."
            except HTTPException as e:
                if e.status_code != status.HTTP_402_PAYMENT_REQUIRED:
                    raise
                note = f"{RULES_NOTE}: your organization's AI credits for this month are used up."
        result = _run(con, parsed) if parsed else None
        if parsed and isinstance(result, QueryError):
            log.warning("ask: AI spec failed in the query engine: %s", result)
            parsed, answered_by, note = None, "rules", f"{RULES_NOTE}: the AI's reading couldn't be run."
        if parsed is None:
            parsed = parse_question(question, datasets, con, vocabulary=vocabulary)
            if parsed is None:
                track("question_asked", {"answered": False, "answered_by": "rules", "question_length": len(question)})
                return AskOut(
                    answered=False,
                    question=question,
                    message="I couldn't match that to your columns. Try naming one, like these:",
                    suggestions=suggestions(datasets),
                    answered_by="rules",
                    ai_note=note,
                )
            result = _run(con, parsed)
        if isinstance(result, QueryError):
            return AskOut(answered=False, question=question, message=str(result), suggestions=suggestions(datasets),
                          answered_by=answered_by, ai_note=note)
        out_rows, insight, work = result
    finally:
        con.close()
    f = parsed.filters
    track("question_asked", {"answered": True, "answered_by": answered_by, "question_length": len(question), "row_count": len(out_rows)})
    return AskOut(
        answered=True,
        question=question,
        spec=parsed.spec,
        rows=out_rows,
        insight=InsightOut(**insight.__dict__),
        dataset_id=parsed.dataset.id,
        dataset_name=parsed.dataset.name,
        understood=parsed.understood,
        date_from=f.date_from.isoformat() if f and f.date_from else None,
        date_to=f.date_to.isoformat() if f and f.date_to else None,
        work=AnswerWork(**work),
        answered_by=answered_by,
        ai_action_id=action_id if answered_by == "ai" else None,
        ai_note=note,
    )


class AgentIn(BaseModel):
    question: str = Field(min_length=2, max_length=1000)


class AgentStep(BaseModel):
    tool: str
    label: str
    sql: str | None
    row_count: int | None
    error: str | None


class AgentChart(BaseModel):
    title: str
    spec: dict
    rows: list[dict]
    dataset_id: str
    date_from: str | None
    date_to: str | None


class AgentOut(BaseModel):
    answer: str
    complete: bool  # False when a limit stopped it early
    steps: list[AgentStep]  # everything it ran, in order, so the answer can be checked
    charts: list[AgentChart]
    ai_action_id: str


@router.post("/agent", response_model=AgentOut)
def ask_agent(body: AgentIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """The data analyst agent (app/ask_agent.py): several steps of looking before it answers."""
    if not get_settings().ask_agent_enabled:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The data analyst agent isn't turned on for this server.")
    if member.role not in CAN_UPLOAD:  # it writes and runs SQL, so the same people as SQL Lab
        raise HTTPException(status.HTTP_403_FORBIDDEN, "The data analyst agent is for data engineers, admins and owners.")
    rows = _rows(db, member)
    if not rows:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Add a dataset first, then ask about it.")
    try:
        a = agent_answer(db, member, body.question.strip(), rows)
    except (AiError, AiUnavailable) as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e)) from e
    return AgentOut(answer=a.answer, complete=a.complete, steps=a.steps, charts=a.charts, ai_action_id=a.action.id)


def _run(con, parsed: Parsed):
    """(rows, insight, work) for a parsed question, or the QueryError that stopped it."""
    try:
        rows, insight = chart_insight(con, parsed.spec, parsed.dataset, parsed.filters)
        return rows, insight, answer_work(con, parsed.spec, parsed.dataset, parsed.filters, rows)
    except QueryError as e:
        return e
