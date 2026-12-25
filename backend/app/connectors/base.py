"""Connections to customers' databases: the shared, connector-independent half of app/connectors.

Each kind of database is a Connector (app/connectors/registry.py); this module validates details,
checks addresses, opens read-only sessions with a deadline and turns driver errors into plain messages.

Safety rules, in order:
- The host must resolve to a public address (unless CONNECTIONS_ALLOW_PRIVATE), so a connection can't
  be pointed at our own Postgres, Redis or cloud metadata. Both drivers connect to the address that was
  checked, so DNS can't swap in a private address between the check and the connect.
- With SSL on, the password is only sent over TLS. A server that doesn't offer TLS is refused.
- Every session is read-only with a statement timeout (see `session`), on top of the advice to use a
  read-only database user.
- Errors are turned into short messages a customer can act on; they never include the password.
- Interactive calls (listing tables, columns, previews) reuse a small pool per connection (`POOL_*`),
  keyed by every detail including the password, so changed details never reuse an old connection, and
  idle pools are closed after `POOL_IDLE_SECONDS`. Syncs always use a connection of their own.
- Certificates for verify-ca/verify-full and client authentication are written, only while needed, to
  a private folder readable by this process alone (`pem_file`), named by their content.
"""

from __future__ import annotations

import atexit
import hashlib
import ipaddress
import logging
import os
import re
import shutil
import socket
import ssl
import tempfile
import threading
import time
from collections import OrderedDict
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field

from sqlalchemy import Connection as SAConnection
from sqlalchemy.engine import Engine
from sqlalchemy.exc import DBAPIError, SQLAlchemyError

from app.config import get_settings
from app.connectors import registry

log = logging.getLogger("app.connectors")

SSL_MODES = ("require", "verify-ca", "verify-full", "disable")
MAX_PEM_BYTES = 32_768
PEM_RE = re.compile(r"^\s*-----BEGIN [A-Z0-9 ]+-----[\s\S]+-----END [A-Z0-9 ]+-----\s*$")
# Interactive pools: small, short-lived, checked before use.
POOL_SIZE = 1
POOL_OVERFLOW = 1
POOL_WAIT_SECONDS = 5
POOL_IDLE_SECONDS = 120
MAX_POOLS = 64
CONNECT_TIMEOUT = 10
STATEMENT_TIMEOUT_MS = 60_000
# A customer's server enforces the statement timeout only if it is honest and alive, so we keep our own clock.
INTERACTIVE_DEADLINE = 60  # testing a connection, listing tables, previews: a person is waiting
SESSION_DEADLINE = 270  # a sync, inside the worker's 300-second job limit
TOO_SLOW = "The database took too long to answer, so we stopped waiting. Try again, or check that it's healthy."


class ConnectorError(ValueError):
    """A problem with a connection the customer can fix; the message is shown as-is.

    `transient` is True when trying again soon may work (the connection dropped, the server was busy or
    didn't answer in time); the sync engine retries those with backoff, and nothing else.
    """

    transient: bool = False


TRANSIENT_ERRORS = {"lost", "busy", "locked", "unreachable"}


def _failure(cls: type[ConnectorError], message: str, transient: bool) -> ConnectorError:
    err = cls(message)
    err.transient = transient
    return err


class QueryProblem(ConnectorError):
    """The database is reachable, but this table or query can't be read. The connection itself is fine."""


def _has_control_chars(value: str) -> bool:
    return any(ord(c) < 32 or ord(c) == 127 for c in value)


@dataclass(frozen=True)
class ConnSpec:
    kind: str
    host: str
    port: int
    database: str
    username: str
    password: str = field(repr=False)  # kept out of logs, tracebacks and error reports
    ssl_mode: str = "require"
    # PEM text, write-only like the password: the server's CA (verify-ca / verify-full against a private
    # CA) and a client certificate and key (servers that authenticate clients by certificate).
    ssl_ca: str | None = field(default=None, repr=False)
    ssl_cert: str | None = field(default=None, repr=False)
    ssl_key: str | None = field(default=None, repr=False)

    def __post_init__(self) -> None:
        connector = registry.get(self.kind)  # ConnectorError naming the supported databases
        modes = connector.capabilities.ssl_modes
        if self.ssl_mode not in modes:
            raise ConnectorError(f"SSL must be {' or '.join(filter(None, (', '.join(modes[:-1]), modes[-1])))}.")
        certs = {"CA certificate": self.ssl_ca, "client certificate": self.ssl_cert, "client key": self.ssl_key}
        if any(certs.values()):
            if not connector.capabilities.client_certificates:
                raise ConnectorError(f"{connector.label} connections don't take certificates here. Leave them empty.")
            if self.ssl_mode == "disable":
                raise ConnectorError("Certificates need SSL. Choose an SSL mode other than Off.")
            for label, pem in certs.items():
                if pem and (len(pem) > MAX_PEM_BYTES or not PEM_RE.match(pem)):
                    raise ConnectorError(f"The {label} must be PEM text, starting with -----BEGIN.")
            if bool(self.ssl_cert) != bool(self.ssl_key):
                raise ConnectorError("Add both the client certificate and its key, or neither.")
        if self.ssl_mode == "verify-ca" and not self.ssl_ca:
            raise ConnectorError("SSL mode “Verify CA” needs the server's CA certificate.")
        if not (0 < self.port < 65536):
            raise ConnectorError("The port must be between 1 and 65535.")
        if any(_has_control_chars(v) for v in (self.host, self.database, self.username)) or "\x00" in self.password:
            raise ConnectorError("The connection details contain characters that aren't allowed.")
        connector.validate(self)

    @property
    def connector(self) -> registry.Connector:
        return registry.get(self.kind)


def spec_for(conn, password: str | None = None) -> ConnSpec:
    """ConnSpec for a saved Connection; decrypts the stored secrets unless a password is given.

    Secrets live in connection_secrets; rows saved before that table existed are read from the old
    column on connections, which is still written for them (see app/models.py ConnectionSecret).
    """
    from app.crypto import decrypt

    secret = getattr(conn, "secret", None)
    stored = secret.password_enc if secret is not None else conn.secret_enc

    def maybe(value: str | None) -> str | None:
        return decrypt(value) if value else None

    return ConnSpec(
        kind=conn.kind, host=conn.host, port=conn.port, database=conn.database, username=conn.username,
        password=password if password is not None else decrypt(stored), ssl_mode=conn.ssl_mode,
        ssl_ca=maybe(secret.ssl_ca_enc) if secret is not None else None,
        ssl_cert=maybe(secret.ssl_cert_enc) if secret is not None else None,
        ssl_key=maybe(secret.ssl_key_enc) if secret is not None else None,
    )


def blocked_address(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    """True for anything that isn't a public internet address."""
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return (
        ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast
        or ip.is_reserved or ip.is_unspecified or not ip.is_global
    )


def resolve_public(host: str) -> str:
    """The address to connect to, after checking every address the host resolves to is public."""
    host = host.strip()
    if not host or len(host) > 253 or any(c in host for c in " /\\@?#") or _has_control_chars(host):
        raise ConnectorError("Enter just the host name, for example db.example.com.")
    try:
        infos = socket.getaddrinfo(host, None, proto=socket.IPPROTO_TCP)
    except UnicodeError as e:  # a label the resolver can't encode: empty, or over 63 characters
        raise ConnectorError("Enter just the host name, for example db.example.com.") from e
    except OSError as e:
        raise ConnectorError(f"We couldn't find the host “{host}”. Check the spelling.") from e
    addrs = list(dict.fromkeys(info[4][0] for info in infos))
    if not addrs:
        raise ConnectorError(f"We couldn't find the host “{host}”. Check the spelling.")
    if not get_settings().connections_allow_private:
        for a in addrs:
            if blocked_address(ipaddress.ip_address(a.split("%")[0])):
                raise ConnectorError(
                    "That host is on a private network. Use the database's public address, and allowlist our IP in its firewall."
                )
    # IPv4 first: many servers and containers have no working IPv6 route.
    return sorted(addrs, key=lambda a: ":" in a)[0]


def ca_file() -> str | None:
    try:
        import certifi

        return certifi.where()
    except ImportError:  # fall back to the system store
        return None


_ca_file = ca_file  # older name

_pem_dir: str | None = None
_pem_lock = threading.Lock()


def _remove_pem_dir() -> None:
    if _pem_dir:
        shutil.rmtree(_pem_dir, ignore_errors=True)


def pem_file(pem: str) -> str:
    """The path of a file holding `pem`, in a folder only this process can read (0700, files 0600).

    Named by content, so the same certificate is written once and two connections never collide.
    The folder is removed when the process exits.
    """
    global _pem_dir
    with _pem_lock:
        if _pem_dir is None:
            _pem_dir = tempfile.mkdtemp(prefix="vyuham-certs-")
            os.chmod(_pem_dir, 0o700)
            atexit.register(_remove_pem_dir)
        path = os.path.join(_pem_dir, hashlib.sha256(pem.encode()).hexdigest() + ".pem")
        if not os.path.exists(path):
            fd = os.open(path + ".tmp", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w", encoding="ascii", errors="strict") as f:
                f.write(pem.strip() + "\n")
            os.replace(path + ".tmp", path)
        return path


class _Deadline:
    """Cuts the connection when time is up, so a server that stops answering can't hold a thread forever."""

    def __init__(self, seconds: float, interrupt: Callable = lambda raw: None) -> None:
        self.interrupt = interrupt
        self.raw = None
        self.fired = False
        self._lock = threading.Lock()
        self.timer = threading.Timer(seconds, self._fire)
        self.timer.daemon = True

    def watch(self, raw):
        with self._lock:
            self.raw = raw
            late = self.fired
        if late:  # time ran out while the driver was still connecting: nothing else will cut this one
            self._cut(raw)
        return raw

    def _fire(self) -> None:
        with self._lock:
            self.fired = True
            raw = self.raw
        if raw is not None:  # still connecting: watch() cuts it as soon as the driver hands it over
            self._cut(raw)

    def _cut(self, raw) -> None:
        self.interrupt(raw)


def engine_for(spec: ConnSpec, on_connect: Callable = lambda raw: raw) -> Engine:
    """A single-use engine (no pool) for one sync, test or listing, to the checked address."""
    connector = spec.connector
    return connector.create_engine(spec, connector.resolve(spec), on_connect)


def pool_args(pooled: bool) -> dict:
    """create_engine arguments: no pool, or the small interactive pool."""
    from sqlalchemy.pool import NullPool, QueuePool

    if not pooled:
        return {"poolclass": NullPool}
    return {
        "poolclass": QueuePool, "pool_size": POOL_SIZE, "max_overflow": POOL_OVERFLOW,
        # No pool_pre_ping: SQLAlchemy pings before any hook runs, so a silent server would hold the thread.
        # session() pings a reused connection itself, once the deadline is watching it.
        "pool_timeout": POOL_WAIT_SECONDS, "pool_recycle": POOL_IDLE_SECONDS,
    }


_CURRENT = threading.local()  # the deadline of the session this thread is opening, for pooled connects


def _watch_current(raw):
    """A pooled engine's connect hook: the session borrowing the connection watches it while it is made."""
    _CURRENT.fresh = True
    clock = getattr(_CURRENT, "clock", None)
    return clock.watch(raw) if clock is not None else raw


def _alive(engine: Engine, raw) -> bool:
    try:
        return engine.dialect.do_ping(raw) is not False
    except Exception:  # noqa: BLE001 - any failure means the pooled connection is unusable
        return False


def _pool_key(spec: ConnSpec) -> str:
    raw = "\x00".join(str(v) for v in (
        spec.kind, spec.host.strip().lower(), spec.port, spec.database, spec.username, spec.password,
        spec.ssl_mode, spec.ssl_ca, spec.ssl_cert, spec.ssl_key,
    ))
    return hashlib.sha256(raw.encode()).hexdigest()


class _Pools:
    """Pooled engines for interactive calls, newest last; idle ones are closed on the next lookup."""

    def __init__(self) -> None:
        self._engines: OrderedDict[str, tuple[Engine, float]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, spec: ConnSpec) -> Engine:
        key = _pool_key(spec)
        now = time.monotonic()
        stale: list[Engine] = []
        with self._lock:
            for k, (eng, used) in list(self._engines.items()):
                if now - used > POOL_IDLE_SECONDS:
                    stale.append(eng)
                    del self._engines[k]
            hit = self._engines.pop(key, None)
            engine = hit[0] if hit else None
        for eng in stale:
            eng.dispose()
        if engine is None:
            connector = spec.connector
            # The address is checked once per pool; a pooled connection keeps the address it was made with.
            engine = connector.create_engine(spec, connector.resolve(spec), _watch_current, pooled=True)
        with self._lock:
            self._engines[key] = (engine, now)
            evicted = []
            while len(self._engines) > MAX_POOLS:
                evicted.append(self._engines.popitem(last=False)[1][0])
        for eng in evicted:
            eng.dispose()
        return engine

    def drop(self, spec: ConnSpec) -> None:
        with self._lock:
            hit = self._engines.pop(_pool_key(spec), None)
        if hit:
            hit[0].dispose()

    def clear(self) -> None:
        with self._lock:
            engines = [e for e, _ in self._engines.values()]
            self._engines.clear()
        for eng in engines:
            eng.dispose()

    def __len__(self) -> int:
        return len(self._engines)


POOLS = _Pools()


def forget(spec: ConnSpec) -> None:
    """Close the interactive pool for these details (the connection was changed, turned off or deleted)."""
    POOLS.drop(spec)


@contextmanager
def session(spec: ConnSpec, deadline: float | None = None, pooled: bool = False) -> Iterator[SAConnection]:
    """A read-only transaction on the customer's database, closed (and rolled back) afterwards.

    Failures become a ConnectorError. Once the session is open they are a QueryProblem, because the
    connection itself worked. `pooled` borrows a connection from the interactive pool instead of
    opening one of its own; a pooled connection that failed or ran out of time is thrown away.
    """
    engine: Engine | None = None
    opened = False
    connector = spec.connector
    clock = _Deadline(SESSION_DEADLINE if deadline is None else deadline, connector.interrupt)
    clock.timer.start()
    broken = False
    if pooled:
        _CURRENT.clock, _CURRENT.fresh = clock, False
    try:
        engine = POOLS.get(spec) if pooled else engine_for(spec, clock.watch)
        with engine.connect() as conn:
            raw = clock.watch(conn.connection.dbapi_connection)  # pooled: covers a connection made earlier
            if pooled and not _CURRENT.fresh and not _alive(engine, raw):
                conn.invalidate()  # died while pooled; the next use makes (and watches) a fresh one
                clock.watch(conn.connection.dbapi_connection)
            with conn.begin() as tx:
                connector.begin(conn)
                opened = True
                yield conn
                tx.rollback()  # nothing to keep: read-only
    except ConnectorError:
        broken = True
        raise
    except SQLAlchemyError as e:
        broken = True
        _log_failure(spec, e, opened)
        cls = QueryProblem if opened else ConnectorError
        if clock.fired:
            raise _failure(cls, TOO_SLOW, True) from e
        raise _failure(cls, friendly_error(e, spec), error_key(e, spec) in TRANSIENT_ERRORS) from e
    except (OSError, EOFError, UnicodeError, OverflowError) as e:  # the network, or a value the driver can't decode
        broken = True
        _log_failure(spec, e, opened)
        message = TOO_SLOW if clock.fired else "The connection to the database failed while reading. Try again in a moment."
        raise _failure(QueryProblem if opened else ConnectorError, message, isinstance(e, (OSError, EOFError))) from e
    finally:
        clock.timer.cancel()
        if pooled:
            _CURRENT.clock = None
        if engine is not None and not pooled:
            engine.dispose()
        elif pooled and (broken or clock.fired):
            POOLS.drop(spec)  # don't hand a cut or failing connection to the next request


def interactive_session(spec: ConnSpec):
    """A session for something a person is waiting on, from the connection's interactive pool."""
    return session(spec, deadline=INTERACTIVE_DEADLINE, pooled=True)


def _codes(e: BaseException) -> tuple[BaseException | None, str | None, int | None]:
    """The driver's exception, its SQLSTATE (Postgres) and its error number (MySQL)."""
    orig = e.orig if isinstance(e, DBAPIError) else None
    sqlstate = getattr(orig, "sqlstate", None)
    args = getattr(orig, "args", ())
    if args and isinstance(args[0], tuple):  # pymssql wraps a failed connection once more
        args = args[0]
    return orig, sqlstate, args[0] if args and isinstance(args[0], int) else None


def _log_failure(spec: ConnSpec, e: BaseException, opened: bool) -> None:
    """Enough to diagnose a failure. Driver messages are left out: they can quote names and SQL."""
    orig, sqlstate, errno = _codes(e)
    log.warning(
        "connector failure kind=%s stage=%s error=%s sqlstate=%s errno=%s",
        spec.kind, "query" if opened else "connect", type(orig if orig is not None else e).__name__, sqlstate, errno,
    )


# Checked in order against the message with quoted names removed, so a user called "russell" isn't an SSL problem.
_TEXT_RULES = [
    (r"password authentication failed|access denied|role\s+does not exist", "auth"),
    (r"pg_hba\.conf", "not_allowed"),
    (r"does not support ssl|ssl is not enabled", "no_tls"),
    (r"\bssl\b|\btls\b|certificate", "tls"),
    (r"database\s+does not exist|unknown database", "no_database"),
    (r"lock timeout|lock wait timeout", "locked"),
    (r"statement timeout|canceling statement|maximum statement execution", "slow"),
    (r"timeout|timed out", "unreachable"),
    (r"refused|could not connect|cannot connect|no route to host|unreachable|could not translate", "refused"),
    (r"server closed|connection (was )?(lost|closed|reset)|terminating connection", "lost"),
    (r"too many (connections|clients)|remaining connection slots", "busy"),
    (r"read-only|read only", "read_only"),
    (r"permission denied|command denied", "denied"),
]


def _messages(spec: ConnSpec) -> dict[str, str]:
    where = f"{spec.host}:{spec.port}"
    return {
        "auth": "The username or password was rejected.",
        "database_denied": f"This user isn't allowed to use the database “{spec.database}”.",
        "no_database": f"There's no database called “{spec.database}” on this server.",
        "not_allowed": "This database doesn't accept connections from Vyuham. Allowlist our IP for this user, and check its SSL rules.",
        "no_tls": "This server doesn't offer SSL. Turn SSL on for the database, or set SSL to Off if you accept an unencrypted connection.",
        "tls": "The SSL connection failed. Try SSL mode “Require”, or check the server's certificate.",
        "slow": f"The query took longer than {STATEMENT_TIMEOUT_MS // 1000} seconds. Pick fewer columns or add a filter.",
        "unreachable": f"Couldn't reach {where} in time. Check the host and port, and allowlist our IP in the database's firewall.",
        "refused": f"{where} refused the connection. Check the host and port, and that the database accepts outside connections.",
        "lost": "The database closed the connection. Try again in a moment.",
        "busy": "The database has too many connections right now. Try again in a moment.",
        "locked": "That table is locked by a change running in your database, so we stopped waiting. Try again in a moment.",
        "read_only": "Vyuham only reads data, so this statement isn't allowed.",
        "denied": "This user isn't allowed to read that table. Grant it SELECT, or use a different user.",
        "no_table": "That table doesn't exist, or this user can't see it.",
        "no_column": "The query names a column that doesn't exist.",
        "syntax": "The database couldn't read this query. Check the SQL.",
        "duplicate": "Two columns have the same name. Give each one its own name with AS.",
        "unnamed": "One of the columns has no name. Give it one with AS.",
    }


def _raw_message(e: Exception, spec: ConnSpec) -> str:
    orig, _sqlstate, errno = _codes(e)
    detail = orig.args[1] if errno is not None and len(orig.args) > 1 else (orig if orig is not None else e)
    raw = detail.decode("utf-8", "replace") if isinstance(detail, bytes) else str(detail)
    if spec.password:  # belt and braces: never echo the password
        raw = raw.replace(spec.password, "••••")
    return raw


def error_key(e: Exception, spec: ConnSpec) -> str | None:
    """What kind of failure this is ("auth", "lost", ...), from the driver's codes or, failing that, its message."""
    _orig, sqlstate, errno = _codes(e)
    connector = registry.find(spec.kind)
    key = connector.message_key(_raw_message(e, spec)) if connector else None
    if key:
        return key
    for c in ([connector] if connector else []) + registry.all_connectors():  # this database's codes first
        key = c.sql_states.get(sqlstate or "") or c.error_numbers.get(errno or 0)
        if key:
            return key
    plain = _raw_message(e, spec).lower().replace("can't", "cannot")
    plain = re.sub(r"\"[^\"]*\"|`[^`]*`|'[^']*'", "", plain)
    return next((k for pattern, k in _TEXT_RULES if re.search(pattern, plain)), None)


def friendly_error(e: Exception, spec: ConnSpec) -> str:
    orig, _sqlstate, _errno = _codes(e)
    raw = _raw_message(e, spec)
    connector = registry.find(spec.kind)
    messages = {**_messages(spec), **(connector.messages if connector else {})}
    key = error_key(e, spec)
    if key is not None:
        return messages[key]
    if type(orig).__name__ == "DataError":
        return "A value couldn't be read, such as an infinite date. Leave that column out or cast it to text with a query."
    first_line = raw.strip().splitlines()[0][:300] if raw.strip() else ""
    return first_line if orig is not None and first_line else "The database returned an error."
