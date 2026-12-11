"""Phase 1 foundation: the analyst → data_engineer rename, the module permissions, and the secrets store."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import secrets_store
from app.governance import policy_method
from app.models import AuditLog, Secret, WorkspaceMember, canonical_role
from app.permissions import Perm, check_role_change, permissions_for, rank
from tests.conftest import accept, add_org, add_user, invite
from tests.test_query import sign_in

U1 = "tok-1.c2lnbmF0dXJl"


def test_legacy_analyst_name_maps_to_data_engineer():
    assert canonical_role("analyst") == "data_engineer"
    assert canonical_role("viewer") == "viewer"
    assert permissions_for("analyst") == permissions_for("data_engineer")
    assert rank("analyst") == rank("data_engineer") > rank("viewer")
    check_role_change("admin", "viewer", "analyst")  # an admin may still assign it by the old name


def test_module_permissions_by_role():
    engineer, admin, viewer = permissions_for("data_engineer"), permissions_for("admin"), permissions_for("viewer")
    for p in (Perm.ML_WRITE, Perm.GENAI_WRITE, Perm.EVALS_WRITE):
        assert p in engineer and p in admin and p not in viewer
    for p in (Perm.ML_DEPLOY, Perm.GENAI_ADMIN, Perm.GUARDRAILS_MANAGE, Perm.EVALS_OVERRIDE, Perm.LAKEHOUSE_MANAGE):
        assert p in admin and p not in engineer and p not in viewer
    assert permissions_for("owner") >= admin
    # Nobody lost anything the old analyst role had.
    for p in (Perm.DATA_WRITE, Perm.CONTENT_WRITE, Perm.CONTENT_VIEW, Perm.GOVERNANCE_VIEW, Perm.USAGE_VIEW):
        assert p in engineer


def test_policy_exemption_written_with_old_name_still_applies():
    rules = {"labels": ["confidential"], "method": "partial", "exempt_roles": ["analyst"]}
    assert policy_method(rules, "confidential", None, "data_engineer") is None
    assert policy_method(rules, "confidential", None, "viewer") == "partial"


def test_invitation_by_old_role_name_is_stored_as_data_engineer(client, engine):
    sign_in(client, engine)
    token = invite(client, "u2@acme.co", "analyst")
    client.cookies.set("better-auth.session_token", add_user(engine, uid="u2", token="tok-2", name="Ravi", company="Ravi Co"))
    assert accept(client, token).status_code == 200
    with Session(engine) as db:
        u1_ws = db.scalars(select(WorkspaceMember.workspace_id).where(WorkspaceMember.user_id == "u1")).all()
        roles = db.scalars(select(WorkspaceMember.role).where(WorkspaceMember.user_id == "u2", WorkspaceMember.workspace_id.in_(u1_ws))).all()
        assert roles == ["data_engineer"]


def test_secrets_are_encrypted_rotated_audited_and_never_described(engine):
    add_user(engine, uid="u9", token="tok-9", onboarded=False)  # the owner must exist: Postgres checks the FK
    _, ws = add_org(engine, "u9", "Secret Co")
    with Session(engine) as db:
        member = db.scalar(select(WorkspaceMember).where(WorkspaceMember.workspace_id == ws))
        row = secrets_store.put(db, member, "llm_provider", "openai", "sk-test-1234567890abcd")
        db.commit()
        assert "1234567890" not in row.value_enc and row.last4 == "abcd"
        assert secrets_store.reveal(db, ws, "llm_provider", "openai") == "sk-test-1234567890abcd"
        assert "value" not in secrets_store.describe(row) and "value_enc" not in secrets_store.describe(row)

        secrets_store.put(db, member, "llm_provider", "openai", "sk-test-rotated-0000wxyz")
        db.commit()
        assert db.scalars(select(Secret).where(Secret.workspace_id == ws)).all() == [row]
        assert secrets_store.reveal(db, ws, "llm_provider", "openai") == "sk-test-rotated-0000wxyz"

        assert secrets_store.delete(db, member, "llm_provider", "openai") is True
        db.commit()
        assert secrets_store.reveal(db, ws, "llm_provider", "openai") is None
        actions = db.scalars(select(AuditLog.action).where(AuditLog.target_type == "secret")).all()
        assert actions == ["secret.create", "secret.rotate", "secret.delete"]
        details = " ".join(str(d) for d in db.scalars(select(AuditLog.detail).where(AuditLog.target_type == "secret")))
        assert "sk-test" not in details


def test_secret_kinds_and_empty_values_are_refused(engine):
    add_user(engine, uid="u8", token="tok-8", onboarded=False)  # the owner must exist: Postgres checks the FK
    _, ws = add_org(engine, "u8", "Strict Co")
    with Session(engine) as db:
        member = db.scalar(select(WorkspaceMember).where(WorkspaceMember.workspace_id == ws))
        for kind, value in (("password_manager", "x" * 10), ("mlflow", "")):
            try:
                secrets_store.put(db, member, kind, "n", value)
            except ValueError:
                continue
            raise AssertionError(f"{kind!r} with {value!r} was accepted")


def test_module_tasks_route_to_their_own_queues():
    from app.worker import celery_app

    def queue(name):
        q = celery_app.amqp.router.route({}, name).get("queue")
        return getattr(q, "name", q)

    assert queue("vyuham.ml.train") == "ml"
    assert queue("vyuham.ai.embed") == "ai"
    assert queue("vyuham.sandbox.run") == "sandbox"
    assert queue("vyuham.run_job") == "celery"  # existing jobs stay on the default queue
