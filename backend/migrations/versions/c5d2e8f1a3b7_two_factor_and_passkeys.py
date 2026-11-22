"""two-factor sign-in and passkeys (Better Auth twoFactor and @better-auth/passkey plugins)

Revision ID: c5d2e8f1a3b7
Revises: a7c41e9d2b6f
Create Date: 2026-11-22 12:00:00.000000

Shapes and column names are Better Auth 1.7.25's (printed with better-auth/db getAuthTables);
keep in sync with frontend/src/lib/auth.ts and backend/app/auth_tables.py.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c5d2e8f1a3b7'
down_revision: Union[str, Sequence[str], None] = 'a7c41e9d2b6f'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('user') as batch:
        batch.add_column(sa.Column('twoFactorEnabled', sa.Boolean(), nullable=False, server_default=sa.false()))

    op.create_table(
        'twoFactor',
        sa.Column('id', sa.String(length=64), nullable=False),
        sa.Column('secret', sa.Text(), nullable=False),
        sa.Column('backupCodes', sa.Text(), nullable=False),
        sa.Column('userId', sa.String(length=64), nullable=False),
        sa.Column('verified', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('failedVerificationCount', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('lockedUntil', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['userId'], ['user.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_twoFactor_userId', 'twoFactor', ['userId'])
    op.create_index('ix_twoFactor_secret', 'twoFactor', ['secret'])

    op.create_table(
        'passkey',
        sa.Column('id', sa.String(length=64), nullable=False),
        sa.Column('name', sa.Text(), nullable=True),
        sa.Column('publicKey', sa.Text(), nullable=False),
        sa.Column('userId', sa.String(length=64), nullable=False),
        sa.Column('credentialID', sa.String(length=512), nullable=False),
        sa.Column('counter', sa.BigInteger(), nullable=False),
        sa.Column('deviceType', sa.String(length=32), nullable=False),
        sa.Column('backedUp', sa.Boolean(), nullable=False),
        sa.Column('transports', sa.Text(), nullable=True),
        sa.Column('createdAt', sa.DateTime(timezone=True), nullable=True),
        sa.Column('aaguid', sa.String(length=64), nullable=True),
        sa.ForeignKeyConstraint(['userId'], ['user.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_passkey_userId', 'passkey', ['userId'])
    op.create_index('ix_passkey_credentialID', 'passkey', ['credentialID'])


def downgrade() -> None:
    op.drop_index('ix_passkey_credentialID', table_name='passkey')
    op.drop_index('ix_passkey_userId', table_name='passkey')
    op.drop_table('passkey')
    op.drop_index('ix_twoFactor_secret', table_name='twoFactor')
    op.drop_index('ix_twoFactor_userId', table_name='twoFactor')
    op.drop_table('twoFactor')
    with op.batch_alter_table('user') as batch:
        batch.drop_column('twoFactorEnabled')
