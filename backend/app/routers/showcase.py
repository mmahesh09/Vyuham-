"""The website's "Trusted by" section: companies that agreed to be shown, kept by staff.

A company is public only while staff have switched it on, and that needs a logo and who gave permission, and when.
With no such company the list is empty and the website shows no section at all.
"""

from __future__ import annotations

import re
from datetime import date

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from pydantic import BaseModel, Field, HttpUrl, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import TrustedCompany
from app.schemas import UtcDatetime
from app.security import require_staff

public = APIRouter(prefix="/showcase/companies", tags=["showcase"])
admin = APIRouter(prefix="/support/admin/companies", tags=["showcase"], dependencies=[Depends(require_staff)])

MAX_LOGO_BYTES = 200 * 1024
# What could run or reach out from inside an SVG. The headers below stop it too; a real logo has none of it.
_ACTIVE_SVG = re.compile(rb"<script|<foreignobject|<!doctype|<!entity|javascript:|[\s\"'/]on[a-z]+\s*=", re.I)


class CompanyIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    website_url: HttpUrl
    description: str | None = Field(default=None, max_length=300)
    case_study_url: HttpUrl | None = None
    permission_by: str | None = Field(default=None, max_length=200)  # the person at the company who agreed
    permission_on: date | None = None
    visible: bool = False

    @field_validator("name", "description", "case_study_url", "permission_by", "permission_on", mode="before")
    @classmethod
    def _tidy(cls, v: object) -> object:
        """Spaces around a value don't count, and an empty box means nothing was given."""
        return (v.strip() or None) if isinstance(v, str) else v

    @field_validator("permission_on")
    @classmethod
    def _not_later(cls, v: date | None) -> date | None:
        if v is not None and v > date.today():
            raise ValueError("The permission date can't be in the future.")
        return v


class PublicCompany(BaseModel):
    id: str
    name: str
    website_url: str
    description: str | None
    case_study_url: str | None
    logo_version: int  # goes in the logo's address, so a new logo isn't hidden by a cached one


class CompanyOut(PublicCompany):
    has_logo: bool
    permission_by: str | None
    permission_on: date | None
    visible: bool
    updated_at: UtcDatetime


class OrderIn(BaseModel):
    ids: list[str] = Field(max_length=500)


def _out(c: TrustedCompany) -> dict:
    return {
        "id": c.id, "name": c.name, "website_url": c.website_url, "description": c.description, "case_study_url": c.case_study_url,
        "logo_version": c.logo_version, "has_logo": c.logo_type is not None, "permission_by": c.permission_by,
        "permission_on": c.permission_on, "visible": c.visible, "updated_at": c.updated_at,
    }


def _ordered(db: Session) -> list[TrustedCompany]:
    return list(db.scalars(select(TrustedCompany).order_by(TrustedCompany.position, TrustedCompany.created_at)))


def _get(db: Session, company_id: str) -> TrustedCompany:
    company = db.get(TrustedCompany, company_id)
    if company is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Company not found")
    return company


def _may_show(c: TrustedCompany) -> bool:
    return bool(c.logo_type and c.permission_by and c.permission_on)


def _logo(c: TrustedCompany, cache: str) -> Response:
    """The image alone: nothing inside it may run or load, even when someone opens its address."""
    return Response(c.logo, media_type=c.logo_type, headers={
        "Cache-Control": cache, "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    })


@public.get("", response_model=list[PublicCompany])
def shown_companies(db: Session = Depends(get_db)):
    """Public, no sign-in. Never the permission details, and never a company that isn't shown."""
    return [_out(c) for c in _ordered(db) if c.visible and _may_show(c)]


@public.get("/{company_id}/logo")
def shown_logo(company_id: str, db: Session = Depends(get_db)):
    company = _get(db, company_id)
    if not (company.visible and _may_show(company)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Company not found")
    return _logo(company, "public, max-age=86400")


@admin.get("", response_model=list[CompanyOut])
def list_companies(db: Session = Depends(get_db)):
    return [_out(c) for c in _ordered(db)]


def _apply(company: TrustedCompany, body: CompanyIn) -> None:
    for field, value in body.model_dump(mode="json", exclude={"permission_on"}).items():
        setattr(company, field, value)
    company.permission_on = body.permission_on
    if company.visible and not _may_show(company):
        raise HTTPException(status.HTTP_409_CONFLICT, (
            f"{company.name} can't be shown yet. Add its logo, who gave permission, and the date."))


@admin.post("", response_model=CompanyOut, status_code=status.HTTP_201_CREATED)
def add_company(body: CompanyIn, db: Session = Depends(get_db)):
    company = TrustedCompany(position=(db.scalar(select(func.max(TrustedCompany.position))) or 0) + 1, logo_version=0)
    _apply(company, body)
    db.add(company)
    db.commit()
    return _out(company)


@admin.put("/order", status_code=status.HTTP_204_NO_CONTENT)
def order_companies(body: OrderIn, db: Session = Depends(get_db)):
    companies = {c.id: c for c in _ordered(db)}
    if sorted(body.ids) != sorted(companies):
        raise HTTPException(status.HTTP_409_CONFLICT, "The list changed meanwhile. Reload the page and try again.")
    for position, company_id in enumerate(body.ids, start=1):
        companies[company_id].position = position
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@admin.put("/{company_id}", response_model=CompanyOut)
def update_company(company_id: str, body: CompanyIn, db: Session = Depends(get_db)):
    company = _get(db, company_id)
    _apply(company, body)
    db.commit()
    return _out(company)


def _image_type(data: bytes) -> str | None:
    """What the file is by its contents; its name can say anything."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if re.match(rb"(\xef\xbb\xbf)?\s*(<\?xml[^>]*\?>\s*)?(<!--.*?-->\s*)*<svg[\s>]", data, re.S):
        return "image/svg+xml"
    return None


@admin.put("/{company_id}/logo", response_model=CompanyOut)
def upload_logo(company_id: str, file: UploadFile = File(...), db: Session = Depends(get_db)):
    company = _get(db, company_id)
    data = file.file.read(MAX_LOGO_BYTES + 1)
    if len(data) > MAX_LOGO_BYTES:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "A logo can be up to 200 KB.")
    kind = _image_type(data)
    if kind is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Upload the logo as an SVG, PNG or WebP image.")
    if kind == "image/svg+xml" and _ACTIVE_SVG.search(data):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This SVG holds code, not only a picture. Export it again as a plain SVG, or use a PNG.")
    company.logo, company.logo_type, company.logo_version = data, kind, company.logo_version + 1
    db.commit()
    return _out(company)


@admin.get("/{company_id}/logo")
def preview_logo(company_id: str, db: Session = Depends(get_db)):
    company = _get(db, company_id)
    if company.logo_type is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No logo yet")
    return _logo(company, "private, no-store")


@admin.delete("/{company_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_company(company_id: str, db: Session = Depends(get_db)):
    db.delete(_get(db, company_id))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
