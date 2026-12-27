import enum
import uuid
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, Enum, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from datetime import datetime

from app.database.base import Base
from app.models.common import TimestampMixin, UUIDPrimaryKeyMixin

if TYPE_CHECKING:
    from app.models.pull_request import PullRequest
    from app.models.review_comment import ReviewComment
    from app.models.review_execution import ReviewExecution
    from app.models.review_finding import ReviewFinding
    from app.models.user import User


class ReviewStatus(str, enum.Enum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    PARTIAL = "partial"
    FAILED = "failed"


class CodeReview(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "code_reviews"

    pull_request_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("pull_requests.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    requested_by_user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    status: Mapped[ReviewStatus] = mapped_column(
        Enum(
            ReviewStatus,
            name="review_status",
            values_callable=lambda enum_class: [member.value for member in enum_class],
        ),
        default=ReviewStatus.PENDING,
        nullable=False,
    )
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    total_findings: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    execution_attempt: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_token_usage: Mapped[int | None] = mapped_column(Integer, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    llm_model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    pull_request: Mapped["PullRequest"] = relationship(back_populates="code_reviews")
    requested_by: Mapped["User"] = relationship(back_populates="code_reviews")
    findings: Mapped[list["ReviewFinding"]] = relationship(
        back_populates="code_review",
        cascade="all,delete-orphan",
    )
    comments: Mapped[list["ReviewComment"]] = relationship(
        back_populates="code_review",
        cascade="all,delete-orphan",
    )
    executions: Mapped[list["ReviewExecution"]] = relationship(
        back_populates="code_review",
        cascade="all,delete-orphan",
        order_by="ReviewExecution.attempt",
    )
