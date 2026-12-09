from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import tenancy
from app.product_analytics import posthog_client
from app.db import get_db
from app.models import LoginEvent, Organization, UserProfile
from app.permissions import permissions_for
from app.routers.onboarding import needs_onboarding
from app.routers.organizations import workspace_list
from app.schemas import OrganizationRef, UserOut, UtcDatetime, WorkspaceOut
from app.security import AuthUser, current_user, is_staff, mfa_setup_required

router = APIRouter(tags=["me"])


@router.get("/me", response_model=UserOut)
def me(request: Request, user: AuthUser = Depends(current_user), db: Session = Depends(get_db)):
    """Who is signed in, the workspace they're acting in, their role and what it allows.

    Works before onboarding too (workspace is then null and needs_onboarding true), so the web app
    can send people to set up their organization instead of showing an error.
    """
    if posthog_client:  # person properties (PII lives here, never on events); /me is the app's sign-in check
        posthog_client.set(distinct_id=user.id, properties={"email": user.email, "name": user.name, "company": user.company})
    profile = db.get(UserProfile, user.id)
    base = dict(
        id=user.id, email=user.email, name=user.name, job_role=profile.job_role if profile else None,
        email_verified=user.email_verified, is_staff=is_staff(user),
    )
    try:
        try:
            member = tenancy.resolve(db, user.id, request.headers.get(tenancy.WORKSPACE_HEADER))
        except tenancy.OnboardingRequired:
            raise
        except HTTPException:  # a stale or forged X-Workspace-Id: fall back to the saved choice
            member = tenancy.resolve(db, user.id)
    except tenancy.OnboardingRequired:
        return UserOut(**base, role=None, workspace=None, needs_onboarding=True)
    ws = member.workspace
    org = db.get(Organization, ws.organization_id)
    om = tenancy.org_membership(db, user.id, ws.organization_id)
    return UserOut(
        **base,
        role=member.role,
        org_role=om.role if om else None,
        permissions=sorted(p.value for p in permissions_for(member.role, ws.preferences)),
        workspace=WorkspaceOut.model_validate(ws),
        organization=OrganizationRef(id=org.id, name=org.name, plan=org.plan) if org else None,
        workspaces=[w.model_dump() for w in workspace_list(db, user.id, ws.id)],
        needs_onboarding=needs_onboarding(db, user.id),
        mfa_setup_required=mfa_setup_required(db, user, member.role, ws.organization_id),
    )


class LoginEventOut(BaseModel):
    id: str
    created_at: UtcDatetime
    device: str
    ip_address: str | None
    new_device: bool
    suspicious: bool
    reasons: list[str]
    current: bool


@router.get("/me/login-history", response_model=list[LoginEventOut])
def login_history(user: AuthUser = Depends(current_user), db: Session = Depends(get_db)):
    """The signed-in person's own last 50 sign-ins, newest first (app/logins.py)."""
    rows = db.scalars(select(LoginEvent).where(LoginEvent.user_id == user.id).order_by(LoginEvent.created_at.desc()).limit(50)).all()
    return [
        LoginEventOut(
            id=r.id, created_at=r.created_at, device=r.device, ip_address=r.ip_address, new_device=r.new_device,
            suspicious=r.suspicious, reasons=r.reasons or [], current=r.session_id == user.session_id,
        )
        for r in rows
    ]
