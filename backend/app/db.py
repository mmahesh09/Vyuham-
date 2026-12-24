import time
from collections.abc import Iterator

from sqlalchemy import JSON, create_engine, event, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.sql.elements import TextClause

from app.config import get_settings

# Every JSON column: jsonb on Postgres (indexable, parsed once on write), plain JSON text on SQLite.
JSONType = JSON().with_variant(JSONB(), "postgresql")


class Base(DeclarativeBase):
    pass


def _make_engine(url: str):
    s = get_settings()
    if url.startswith("sqlite"):
        # A file database gets the same pool size as Postgres, so PoolGate's limit matches it. In-memory
        # SQLite uses a single-connection pool that takes no size.
        sized = {} if url in ("sqlite://", "sqlite:///:memory:") else {"pool_size": s.db_pool_size, "max_overflow": s.db_max_overflow}
        return create_engine(url, connect_args={"check_same_thread": False}, pool_pre_ping=True, **sized)
    return create_engine(
        url,
        pool_pre_ping=True,
        pool_size=s.db_pool_size,
        max_overflow=s.db_max_overflow,
        pool_timeout=10,  # fail fast with a clear error rather than queueing requests for 30 s
        pool_recycle=1800,  # managed Postgres closes idle connections; replace ours before it does
    )


engine = _make_engine(get_settings().database_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

_SET = text("SELECT set_config('app.workspace_id', :ws, true), set_config('app.bypass_rls', :bypass, true)")
_SET_WITH_LIMITS = text(
    "SELECT set_config('app.workspace_id', :ws, true), set_config('app.bypass_rls', :bypass, true), "
    "set_config('statement_timeout', :statement, true), set_config('idle_in_transaction_session_timeout', :idle, true)"
)


def apply_rls(session: Session, connection, *, limits: bool = False) -> None:
    """Tell Postgres row-level security which workspace this transaction acts for (app/tenancy.py).

    Transaction-local (`set_config(..., true)`), so a pooled connection never carries one request's
    workspace into the next. Unset means "no rows" for the protected tables. SQLite has no RLS.

    With `limits`, an API session's transaction also gets the statement and idle-in-transaction timeouts
    (DB_STATEMENT_TIMEOUT_MS, DB_IDLE_IN_TRANSACTION_TIMEOUT_MS). They're transaction-local too: Neon's pooler
    doesn't pass connection options through. Worker sessions keep the server's defaults.
    """
    if connection.dialect.name != "postgresql":
        return
    params = {"ws": session.info.get("rls_workspace_id") or "", "bypass": "on" if session.info.get("rls_bypass") else "off"}
    if limits and not session.info.get("worker"):
        s = get_settings()
        connection.execute(_SET_WITH_LIMITS, {**params, "statement": str(s.db_statement_timeout_ms), "idle": str(s.db_idle_in_transaction_timeout_ms)})
    else:
        connection.execute(_SET, params)


@event.listens_for(Session, "after_begin")
def _rls_on_begin(session: Session, transaction, connection) -> None:
    apply_rls(session, connection, limits=True)


@event.listens_for(Session, "do_orm_execute")
def _note_writes(state) -> None:
    """Remember that this transaction may have written, so `release_connection` leaves it open.
    Anything that isn't plainly a SELECT counts as a write."""
    stmt = state.statement
    if state.is_select or (isinstance(stmt, TextClause) and stmt.text.lstrip()[:6].upper() == "SELECT"):
        return
    state.session.info["wrote"] = True


@event.listens_for(Session, "after_flush")
def _note_flush(session: Session, flush_context) -> None:
    session.info["wrote"] = True


@event.listens_for(Session, "after_transaction_end")
def _forget_writes(session: Session, transaction) -> None:
    if transaction.parent is None:  # the outermost transaction ended: its writes are committed or gone
        session.info.pop("wrote", None)


def release_connection(db: Session) -> None:
    """End a read-only transaction so its pooled connection goes back before slow work that doesn't touch
    the database (a DuckDB query, an export), and Postgres doesn't count it as idle in a transaction.

    The next database call starts a new transaction with the same workspace (row-level security) and
    limits. Loaded objects stay usable (`expire_on_commit=False`). When the transaction has written
    anything, it's left alone: those writes must commit or roll back together, as before.
    """
    if not db.in_transaction() or db.new or db.dirty or db.deleted or db.info.get("wrote"):
        return
    db.commit()


def worker_session() -> Session:
    """A session for trusted background code (jobs, schedulers): it may work across workspaces, and its
    transactions get no API time limits (pipelines and syncs legitimately run long)."""
    db = SessionLocal()
    db.info["rls_bypass"] = True
    db.info["worker"] = True
    return db


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


class PoolGate:
    """Let at most as many requests run as the pool has connections; the rest wait their turn.

    A request's session keeps its connection until the request ends, and FastAPI runs sync endpoints and
    their response validation on a 40-thread pool. With more requests in flight than connections, every
    thread could end up blocked checking out a connection that a request holds while it waits for a
    thread: the API stalls until pool timeouts turn into 500s (seen with 100 concurrent users). Waiting
    here holds neither a thread nor a connection, so that cannot happen. Liveness checks skip the queue.
    """

    SKIP = ("/health", "/health/live")

    def __init__(self, app, limit: int | None = None):
        import asyncio

        s = get_settings()
        self.app = app
        self.slots = asyncio.Semaphore(limit or s.db_pool_size + s.db_max_overflow)

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"] in self.SKIP:
            return await self.app(scope, receive, send)
        from app.telemetry import adjust, record

        # How long requests wait for a slot, and how many are waiting: the API's saturation signal.
        started = time.perf_counter()
        adjust("vyuham.pool_gate.waiting", 1)
        try:
            await self.slots.acquire()
        finally:
            adjust("vyuham.pool_gate.waiting", -1)
        record("vyuham.pool_gate.wait", time.perf_counter() - started)
        try:
            return await self.app(scope, receive, send)
        finally:
            self.slots.release()


def check_rls_role(eng) -> None:
    """Row-level security does nothing for a superuser or a BYPASSRLS role. In production, refuse to
    start as one (unless RLS_ENFORCE=false), so a misconfigured deploy can't quietly lose the second wall."""
    import logging

    if eng.dialect.name != "postgresql":
        return
    s = get_settings()
    log = logging.getLogger("app.db")
    try:
        with eng.connect() as c:
            row = c.execute(text("SELECT rolsuper, rolbypassrls, current_user FROM pg_roles WHERE rolname = current_user")).first()
    except Exception:  # the database may not be up yet; the health check reports that
        log.exception("couldn't check the database role for row-level security")
        return
    if row is None or not (row[0] or row[1]):
        return
    msg = (
        f"The API connects to Postgres as {row[2]!r}, which bypasses row-level security. Connect as a role "
        "without SUPERUSER or BYPASSRLS (see DEPLOY.md, 'Row-level security')."
    )
    if s.environment == "production" and s.rls_enforce:
        raise RuntimeError(msg)
    log.warning("%s Tenant isolation still holds through the app's checks.", msg)
