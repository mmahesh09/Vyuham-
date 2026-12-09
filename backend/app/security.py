"""Resolve the signed-in user from Better Auth's session cookie.

Better Auth sets `better-auth.session_token` (or `__Secure-better-auth.session_token`
over HTTPS) to `<token>.<hmac>`, URL-encoded. The token is a random secret stored in the
"session" table, so looking it up is enough to authenticate; we don't need Better Auth's
signing secret here.
"""

from dataclasses import dataclass
from datetime import datetime, timezone
from urllib.parse import unquote

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import WorkspaceMember

SESSION_COOKIES = ("__Secure-better-auth.session_token", "better-auth.session_token")

# The login_events join tells whether this sign-in is already in the login history (app/logins.py).
_SESSION_QUERY = text(
    'SELECT u.id, u.email, u.name, u.company, u."emailVerified", u."twoFactorEnabled", s."expiresAt", '
    's.id AS session_id, s."ipAddress" AS ip_address, s."userAgent" AS user_agent, le.id AS login_event_id '
    'FROM "session" s JOIN "user" u ON u.id = s."userId" '
    'LEFT JOIN login_events le ON le.session_id = s.id '
    'WHERE s.token = :token'
)

MFA_REQUIRED = {
    "code": "mfa_required",
    "message": "Your organization requires two-factor sign-in for owners and admins. Turn on an authenticator app in Profile, then try again.",
}


@dataclass
class AuthUser:
    id: str
    email: str
    name: str
    company: str | None
    email_verified: bool = False
    two_factor_enabled: bool = False
    session_id: str | None = None


def _as_utc(value: object) -> datetime | None:
    """Postgres returns datetimes; SQLite stores Better Auth dates as ISO text or epoch ms."""
    if isinstance(value, datetime):
        dt = value
    elif isinstance(value, (int, float)):
        dt = datetime.fromtimestamp(value / 1000, timezone.utc)
    elif isinstance(value, str):
        try:
            dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    else:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def session_token(request: Request) -> str | None:
    for name in SESSION_COOKIES:
        raw = request.cookies.get(name)
        if raw:
            return unquote(raw).rsplit(".", 1)[0] or None
    return None


def current_user(request: Request, db: Session = Depends(get_db)) -> AuthUser:
    token = session_token(request)
    row = db.execute(_SESSION_QUERY, {"token": token}).first() if token else None
    expires = _as_utc(row.expiresAt) if row else None
    if row is None or expires is None or expires <= datetime.now(timezone.utc):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not signed in")
    from app.product_analytics import identify_request

    identify_request(row.id)  # the request's PostHog context now carries the user for events and errors
    if row.login_event_id is None:  # first request of this sign-in
        from app import logins

        logins.record(db, user_id=row.id, email=row.email, name=row.name, session_id=row.session_id, ip=row.ip_address, user_agent=row.user_agent)
    return AuthUser(
        id=row.id,
        email=row.email,
        name=row.name,
        company=row.company,
        email_verified=bool(row.emailVerified),
        two_factor_enabled=bool(row.twoFactorEnabled),
        session_id=row.session_id,
    )


def mfa_setup_required(db: Session, user: AuthUser, role: str | None, organization_id: str | None) -> bool:
    """An owner or admin without two-factor sign-in, in an organization that requires it."""
    if user.two_factor_enabled or not organization_id:
        return False
    from app.models import Organization
    from app.permissions import FULL_ACCESS

    if role not in FULL_ACCESS:
        return False
    org = db.get(Organization, organization_id)
    return bool(org and org.require_admin_mfa)


def require_verified_email(user: AuthUser) -> None:
    """In production, actions that email other people need a confirmed address (stops spam from throwaway sign-ups)."""
    from app.config import get_settings

    if get_settings().environment == "production" and not user.email_verified:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Confirm your email address first. We sent you a link when you signed up.")


def current_membership(request: Request, user: AuthUser = Depends(current_user), db: Session = Depends(get_db)) -> WorkspaceMember:
    """The workspace membership this request acts as, checked against the database every time.

    The workspace comes from the `X-Workspace-Id` header when sent, else the one the person last
    switched to, else their first. A workspace they can't open is a 403, never a silent fallback.
    Someone with no organization yet gets 409 `onboarding_required`. Nothing is created here:
    onboarding (routers/onboarding.py) and invitations create memberships.
    """
    from app import tenancy

    member = tenancy.resolve(db, user.id, request.headers.get(tenancy.WORKSPACE_HEADER))
    if mfa_setup_required(db, user, member.role, member.organization_id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, MFA_REQUIRED)
    tenancy.bind(db, member.workspace_id)
    from app.errors import identify

    identify(user.id, member.workspace_id)
    return member


def is_staff(user: AuthUser) -> bool:
    """Vyuham support staff (SUPPORT_STAFF_EMAILS). In production the address must be confirmed and the account
    must have two-factor sign-in on: staff can read every workspace's tickets, so a guessed password isn't enough."""
    from app.config import get_settings

    s = get_settings()
    if s.environment == "production" and not (user.email_verified and user.two_factor_enabled):
        return False
    return user.email.lower() in s.staff_emails


def require_staff(user: AuthUser = Depends(current_user), db: Session = Depends(get_db)) -> AuthUser:
    """Staff-only routes answer 404 to everyone else, so they don't advertise themselves.

    Staff tools read across workspaces (the support inbox), so their database session skips
    row-level security; everyone else's stays bound to their workspace.
    """
    if not is_staff(user):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not Found")
    from app import tenancy

    tenancy.bypass(db)
    return user
