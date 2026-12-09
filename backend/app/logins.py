"""Login history, new-device emails and a simple unusual-sign-in check.

Better Auth creates a session row at every sign-in, with the browser's IP address and user agent. The
first time the API sees a session (app/security.py), it records a LoginEvent and compares it with the
person's earlier sign-ins:

- new_device:    this browser + OS has never signed in to the account before.
- new_network:   the address is outside every network (/24, or /48 for IPv6) seen before.
- many_networks: three or more other networks signed in during the last hour.

A sign-in is flagged suspicious when it is a new device on a new network, or many_networks. This is a
heuristic to prompt the person to check, not proof of an attack, so it never blocks the sign-in. The
first sign-in on an account is never flagged: there is nothing to compare it with.

New-device sign-ins get an email, sent in a background thread so the request doesn't wait for it.
"""

from __future__ import annotations

import ipaddress
import logging
import threading
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import LoginEvent

log = logging.getLogger("app.logins")

HISTORY_COMPARED = 500  # earlier sign-ins compared against; plenty for anyone's own devices
_MANY_NETWORKS = 3


def device_label(user_agent: str | None) -> str:
    """"Chrome on Windows". Mirrors frontend/src/features/profile/device.ts."""
    ua = user_agent or ""
    if not ua:
        return "Unknown device"
    browser = next((name for token, name in (("Edg/", "Edge"), ("OPR/", "Opera"), ("Firefox/", "Firefox"), ("Chrome/", "Chrome"), ("Safari/", "Safari")) if token in ua), "Browser")
    os_name = next((name for tokens, name in ((("iPhone", "iPad"), "iOS"), (("Android",), "Android"), (("Windows",), "Windows"), (("Mac OS X",), "macOS"), (("Linux",), "Linux")) if any(t in ua for t in tokens)), "")
    return f"{browser} on {os_name}" if os_name else browser


def network(ip: str | None) -> str | None:
    try:
        addr = ipaddress.ip_address((ip or "").strip())
    except ValueError:
        return None
    if addr.is_unspecified:
        return None  # Better Auth stores "::" or 0.0.0.0 when it saw no address (local dev)
    return str(ipaddress.ip_network(f"{addr}/{24 if addr.version == 4 else 48}", strict=False))


def _utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def assess(previous: list[tuple[str, str | None, datetime]], device: str, net: str | None, now: datetime) -> list[str]:
    """Reasons this sign-in stands out, given earlier (device, network, when) rows."""
    if not previous:
        return []
    reasons = []
    if device not in {d for d, _, _ in previous}:
        reasons.append("new_device")
    if net and net not in {n for _, n, _ in previous}:
        reasons.append("new_network")
    recent = {n for _, n, at in previous if n and n != net and _utc(at) >= now - timedelta(hours=1)}
    if len(recent) >= _MANY_NETWORKS:
        reasons.append("many_networks")
    return reasons


def is_suspicious(reasons: list[str]) -> bool:
    return {"new_device", "new_network"} <= set(reasons) or "many_networks" in reasons


def record(db: Session, *, user_id: str, email: str, name: str, session_id: str, ip: str | None, user_agent: str | None) -> LoginEvent | None:
    """Write the sign-in once. Returns None if another request recorded this session first."""
    now = datetime.now(timezone.utc)
    previous = db.execute(
        select(LoginEvent.device, LoginEvent.ip_network, LoginEvent.created_at)
        .where(LoginEvent.user_id == user_id)
        .order_by(LoginEvent.created_at.desc())
        .limit(HISTORY_COMPARED)
    ).all()
    device, net = device_label(user_agent), network(ip)
    reasons = assess([tuple(p) for p in previous], device, net, now)
    event = LoginEvent(
        user_id=user_id, session_id=session_id, ip_address=(ip or None) and ip[:64], ip_network=net, device=device,
        new_device="new_device" in reasons, suspicious=is_suspicious(reasons), reasons=reasons, created_at=now,
    )
    db.add(event)
    try:
        db.commit()
    except IntegrityError:  # two first requests of the same session raced; the other one recorded it
        db.rollback()
        return None
    if event.new_device:
        notify_new_device(email, name, event)
    return event


def _send_new_device_email(email: str, name: str, device: str, ip: str | None, when: datetime, suspicious: bool) -> None:
    from app import email as mail

    first = (name or "").split(" ")[0] or "there"
    stamp = when.strftime("%d %b %Y, %H:%M UTC")
    lead = f"Hi {first}, your Vyuham account was just signed in to from a device it hasn't seen before."
    detail = f"{device}" + (f", from IP {ip}" if ip else "") + f", on {stamp}."
    if suspicious:
        detail += " It also came from a network your account hasn't used, so please check it."
    act = "If this was you, there's nothing to do. If not, reset your password and sign out every device from your profile."
    subject = "Unusual sign-in to your Vyuham account" if suspicious else "New sign-in to your Vyuham account"
    url = mail.app_link("/profile")
    mail.send(email, subject, mail.render(subject, [lead, detail, act], ("Review signed-in devices", url)), f"{lead}\n\n{detail}\n\n{act}\n\n{url}")


def notify_new_device(email: str, name: str, event: LoginEvent) -> None:
    args = (email, name, event.device, event.ip_address, event.created_at, event.suspicious)
    threading.Thread(target=_safe_send, args=args, daemon=True, name="new-device-email").start()


def _safe_send(*args) -> None:
    try:
        _send_new_device_email(*args)
    except Exception:  # an email problem must never surface to the person signing in
        log.exception("new-device email failed")
