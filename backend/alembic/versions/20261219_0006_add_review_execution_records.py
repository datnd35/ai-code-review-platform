"""add versioned review execution and node step records

Revision ID: 20261219_0006
Revises: 20261213_0005
Create Date: 2026-12-19 12:00:00.000000
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "20261219_0006"
down_revision = "20261213_0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TYPE review_status ADD VALUE IF NOT EXISTS 'partial'")
    op.add_column(
        "code_reviews",
        sa.Column("execution_attempt", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column("code_reviews", sa.Column("total_token_usage", sa.Integer(), nullable=True))
    op.add_column("code_reviews", sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True))

    op.create_table(
        "review_executions",
        sa.Column("code_review_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("attempt", sa.Integer(), nullable=False),
        sa.Column("workflow_id", sa.String(length=120), nullable=False),
        sa.Column("workflow_version", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("token_usage", sa.Integer(), nullable=True),
        sa.Column("finding_count", sa.Integer(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["code_review_id"], ["code_reviews.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code_review_id", "attempt", name="uq_review_executions_review_attempt"),
    )
    op.create_index("ix_review_executions_code_review_id", "review_executions", ["code_review_id"])
    op.create_index("ix_review_executions_status", "review_executions", ["status"])

    op.create_table(
        "review_execution_steps",
        sa.Column("execution_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("node_id", sa.String(length=120), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("token_usage", sa.Integer(), nullable=True),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("not_applicable_reason", sa.Text(), nullable=True),
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["execution_id"], ["review_executions.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("execution_id", "node_id", name="uq_review_execution_steps_execution_node"),
    )
    op.create_index("ix_review_execution_steps_execution_id", "review_execution_steps", ["execution_id"])
    op.create_index("ix_review_execution_steps_status", "review_execution_steps", ["status"])
    op.create_index(
        "ix_review_execution_steps_execution_status",
        "review_execution_steps",
        ["execution_id", "status"],
    )

    op.create_table(
        "review_execution_events",
        sa.Column("execution_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("node_id", sa.String(length=120), nullable=True),
        sa.Column("event_type", sa.String(length=40), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("level", sa.String(length=16), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("attempt", sa.Integer(), nullable=True),
        sa.Column("metadata", sa.JSON(), nullable=False),
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.ForeignKeyConstraint(["execution_id"], ["review_executions.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_review_execution_events_execution_id", "review_execution_events", ["execution_id"])
    op.create_index("ix_review_execution_events_occurred_at", "review_execution_events", ["occurred_at"])
    op.create_index(
        "ix_review_execution_events_execution_time",
        "review_execution_events",
        ["execution_id", "occurred_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_review_execution_events_execution_time", table_name="review_execution_events")
    op.drop_index("ix_review_execution_events_occurred_at", table_name="review_execution_events")
    op.drop_index("ix_review_execution_events_execution_id", table_name="review_execution_events")
    op.drop_table("review_execution_events")
    op.drop_index("ix_review_execution_steps_execution_status", table_name="review_execution_steps")
    op.drop_index("ix_review_execution_steps_status", table_name="review_execution_steps")
    op.drop_index("ix_review_execution_steps_execution_id", table_name="review_execution_steps")
    op.drop_table("review_execution_steps")
    op.drop_index("ix_review_executions_status", table_name="review_executions")
    op.drop_index("ix_review_executions_code_review_id", table_name="review_executions")
    op.drop_table("review_executions")
    op.drop_column("code_reviews", "completed_at")
    op.drop_column("code_reviews", "total_token_usage")
    op.drop_column("code_reviews", "execution_attempt")
    # PostgreSQL enum labels are intentionally retained on downgrade; removing an
    # enum value safely requires a type-rebuild migration and may affect live rows.
