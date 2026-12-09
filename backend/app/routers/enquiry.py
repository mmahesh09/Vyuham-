"""POST /enquiry: the website's "Ask Vyuham" chat. Public, no sign-in; see app/enquiry.py."""

from __future__ import annotations

import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, model_validator
from sqlalchemy.orm import Session

from app import enquiry, ratelimit
from app.db import get_db

log = logging.getLogger("app.enquiry")

router = APIRouter(tags=["enquiry"])


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class EnquiryIn(BaseModel):
    messages: list[Turn] = Field(min_length=1, max_length=40)

    @model_validator(mode="after")
    def _ends_with_question(self):
        if self.messages[-1].role != "user" or not self.messages[-1].content.strip():
            raise ValueError("The last message must be the visitor's question.")
        if len(self.messages[-1].content) > enquiry.MAX_MESSAGE_CHARS:
            raise ValueError(f"Keep questions under {enquiry.MAX_MESSAGE_CHARS} characters.")
        return self


class SourceOut(BaseModel):
    title: str
    url: str


class EnquiryOut(BaseModel):
    answer: str
    sources: list[SourceOut]
    handoff: bool
    followups: list[str]


def _within_daily_cap() -> bool:
    try:
        return ratelimit.hit(enquiry.DAILY_CAP, "enquiry-daily", "site")
    except Exception:  # same stance as the middleware: a broken counter store doesn't take the chat down
        log.warning("enquiry daily cap check failed", exc_info=True)
        return True


@router.post("/enquiry", response_model=EnquiryOut)
def ask(body: EnquiryIn, db: Session = Depends(get_db)):
    if not _within_daily_cap():
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Ask Vyuham has had a busy day. Email the team, or try again tomorrow.")
    try:
        reply = enquiry.answer(db, [m.model_dump() for m in body.messages])
    except enquiry.AiUnavailable as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Ask Vyuham isn't switched on here yet.") from e
    except enquiry.AiError as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e)) from e
    return EnquiryOut(answer=reply.answer, sources=[SourceOut(title=p.title, url=p.url) for p in reply.sources],
                      handoff=reply.handoff, followups=reply.followups)
