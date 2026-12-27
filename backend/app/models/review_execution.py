import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, ForeignKey, Index, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.models.common import TimestampMixin, UUIDPrimaryKeyMixin

if TYPE_CHECKING:
    from app.models.code_review import CodeReview


class ReviewExecution(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "review_executions"
    __table_args__ = (
        UniqueConstraint("code_review_id", "attempt", name="uq_review_executions_review_attempt"),
        Index("ix_review_executions_review_attempt", "code_review_id", "attempt"),
    )

    code_review_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("code_reviews.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    attempt: Mapped[int] = mapped_column(Integer, nullable=False)
    workflow_id: Mapped[str] = mapped_column(String(120), nullable=False)
    workflow_version: Mapped[str] = mapped_column(String(32), nullable=False)
    trace_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending", index=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    token_usage: Mapped[int | None] = mapped_column(Integer, nullable=True)
    finding_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    code_review: Mapped["CodeReview"] = relationship(back_populates="executions")
    steps: Mapped[list["ReviewExecutionStep"]] = relationship(
        back_populates="execution", cascade="all,delete-orphan", order_by="ReviewExecutionStep.created_at",
    )
    events: Mapped[list["ReviewExecutionEventRecord"]] = relationship(
        back_populates="execution", cascade="all,delete-orphan", order_by="ReviewExecutionEventRecord.occurred_at",
    )


class ReviewExecutionStep(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "review_execution_steps"
    __table_args__ = (
        UniqueConstraint("execution_id", "node_id", name="uq_review_execution_steps_execution_node"),
        Index("ix_review_execution_steps_execution_status", "execution_id", "status"),
    )

    execution_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("review_executions.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    node_id: Mapped[str] = mapped_column(String(120), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending", index=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    token_usage: Mapped[int | None] = mapped_column(Integer, nullable=True)
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    not_applicable_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    execution: Mapped[ReviewExecution] = relationship(back_populates="steps")


class ReviewExecutionEventRecord(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "review_execution_events"
    __table_args__ = (Index("ix_review_execution_events_execution_time", "execution_id", "occurred_at"),)

    execution_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("review_executions.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    node_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    event_type: Mapped[str] = mapped_column(String(40), nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    level: Mapped[str] = mapped_column(String(16), nullable=False, default="info")
    message: Mapped[str] = mapped_column(Text, nullable=False)
    attempt: Mapped[int | None] = mapped_column(Integer, nullable=True)
    event_metadata: Mapped[dict] = mapped_column("metadata", JSON, nullable=False, default=dict)

    execution: Mapped[ReviewExecution] = relationship(back_populates="events")
