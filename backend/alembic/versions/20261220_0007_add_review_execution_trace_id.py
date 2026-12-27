"""add optional Langfuse trace id to review executions

Revision ID: 20261220_0007
Revises: 20261219_0006
Create Date: 2026-12-20 10:00:00.000000
"""

from alembic import op
import sqlalchemy as sa

revision = "20261220_0007"
down_revision = "20261219_0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("review_executions", sa.Column("trace_id", sa.String(length=255), nullable=True))


def downgrade() -> None:
    op.drop_column("review_executions", "trace_id")
