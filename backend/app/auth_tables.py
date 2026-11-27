"""Better Auth's core tables (better-auth 1.7), declared here so Alembic owns the schema
and app tables can reference "user". Better Auth writes these rows; this app only reads them.
Column names are Better Auth's defaults (camelCase). Keep in sync with frontend/src/lib/auth.ts
(e.g. the extra `company` field on user).
"""

from sqlalchemy import BigInteger, Boolean, Column, DateTime, ForeignKey, Integer, String, Table, Text, false, true

from app.db import Base

ts = lambda name, nullable=False: Column(name, DateTime(timezone=True), nullable=nullable)  # noqa: E731

user_table = Table(
    "user",
    Base.metadata,
    Column("id", String(64), primary_key=True),
    Column("name", Text, nullable=False),
    Column("email", String(320), nullable=False, unique=True),
    Column("emailVerified", Boolean, nullable=False, default=False),
    Column("image", Text),
    Column("company", String(120)),
    Column("privacyConsentVersion", String(32)),  # policy version agreed to at sign-up (DPDP Act s.6(10))
    Column("twoFactorEnabled", Boolean, nullable=False, default=False, server_default=false()),  # twoFactor plugin
    ts("createdAt"),
    ts("updatedAt"),
)

session_table = Table(
    "session",
    Base.metadata,
    Column("id", String(64), primary_key=True),
    ts("expiresAt"),
    Column("token", String(255), nullable=False, unique=True),
    ts("createdAt"),
    ts("updatedAt"),
    Column("ipAddress", Text),
    Column("userAgent", Text),
    Column("userId", String(64), ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True),
)

account_table = Table(
    "account",
    Base.metadata,
    Column("id", String(64), primary_key=True),
    Column("accountId", Text, nullable=False),
    Column("providerId", Text, nullable=False),
    Column("userId", String(64), ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True),
    Column("accessToken", Text),
    Column("refreshToken", Text),
    Column("idToken", Text),
    ts("accessTokenExpiresAt", True),
    ts("refreshTokenExpiresAt", True),
    Column("scope", Text),
    Column("password", Text),
    ts("createdAt"),
    ts("updatedAt"),
)

# Sign-in / sign-up / password-reset attempt counters (rateLimit.storage = "database" in auth.ts), so
# the limits hold across Vercel's serverless instances instead of resetting per instance.
rate_limit_table = Table(
    "rateLimit",
    Base.metadata,
    Column("id", String(64), primary_key=True),
    Column("key", String(255), nullable=False, unique=True),
    Column("count", Integer, nullable=False),
    Column("lastRequest", BigInteger, nullable=False),  # epoch milliseconds
)

verification_table = Table(
    "verification",
    Base.metadata,
    Column("id", String(64), primary_key=True),
    Column("identifier", Text, nullable=False, index=True),
    Column("value", Text, nullable=False),
    ts("expiresAt"),
    ts("createdAt"),
    ts("updatedAt"),
)

# Authenticator-app secret and hashed backup codes (twoFactor plugin). Better Auth encrypts the secret.
two_factor_table = Table(
    "twoFactor",
    Base.metadata,
    Column("id", String(64), primary_key=True),
    Column("secret", Text, nullable=False, index=True),
    Column("backupCodes", Text, nullable=False),
    Column("userId", String(64), ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True),
    Column("verified", Boolean, nullable=False, default=True, server_default=true()),
    Column("failedVerificationCount", Integer, nullable=False, default=0, server_default="0"),
    ts("lockedUntil", True),
)

# WebAuthn credentials (@better-auth/passkey). Only public keys are stored.
passkey_table = Table(
    "passkey",
    Base.metadata,
    Column("id", String(64), primary_key=True),
    Column("name", Text),
    Column("publicKey", Text, nullable=False),
    Column("userId", String(64), ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True),
    Column("credentialID", String(512), nullable=False, index=True),
    Column("counter", BigInteger, nullable=False),
    Column("deviceType", String(32), nullable=False),
    Column("backedUp", Boolean, nullable=False),
    Column("transports", Text),
    ts("createdAt", True),
    Column("aaguid", String(64)),
)
