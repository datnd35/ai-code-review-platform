from datetime import UTC, datetime
from typing import Any
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.code_review import CodeReview, ReviewStatus
from app.models.review_execution import ReviewExecution, ReviewExecutionEventRecord, ReviewExecutionStep
from app.schemas.review_workflow import ReviewExecutionStatus, ReviewNodeStatus
from app.services.review_workflow_definition import get_default_review_workflow


TERMINAL_NODE_STATUSES = {
    ReviewNodeStatus.COMPLETED.value,
    ReviewNodeStatus.PARTIAL.value,
    ReviewNodeStatus.FAILED.value,
    ReviewNodeStatus.SKIPPED.value,
    ReviewNodeStatus.NOT_APPLICABLE.value,
}


def create_initial_execution(db: Session, review: CodeReview) -> ReviewExecution:
    """Create attempt one in the same transaction as the review request."""
    workflow = get_default_review_workflow()
    review.execution_attempt = max(1, review.execution_attempt + 1)
    execution = ReviewExecution(
        code_review_id=review.id,
        attempt=review.execution_attempt,
        workflow_id=workflow.workflow_id,
        workflow_version=workflow.version,
        status=ReviewExecutionStatus.PENDING.value,
    )
    db.add(execution)
    db.flush()
    _seed_steps(db, execution, review)
    _add_event(
        db, execution, event_type="log", node_id="review-request", level="success",
        message="Review request accepted and execution created.", occurred_at=review.created_at or _now(),
        attempt=execution.attempt,
    )
    return execution


def claim_execution(db: Session, review: CodeReview) -> ReviewExecution:
    """Claim this attempt, or create a fresh attempt after a terminal one."""
    workflow = get_default_review_workflow()
    execution = db.scalar(
        select(ReviewExecution)
        .where(ReviewExecution.code_review_id == review.id)
        .order_by(ReviewExecution.attempt.desc())
        .limit(1)
    )
    now = _now()
    if execution is None or execution.status != ReviewExecutionStatus.PENDING.value:
        review.execution_attempt = max(review.execution_attempt, execution.attempt if execution else 0) + 1
        execution = ReviewExecution(
            code_review_id=review.id,
            attempt=review.execution_attempt,
            workflow_id=workflow.workflow_id,
            workflow_version=workflow.version,
            status=ReviewExecutionStatus.PENDING.value,
        )
        db.add(execution)
        db.flush()
        _seed_steps(db, execution, review)

    execution.status = ReviewExecutionStatus.RUNNING.value
    execution.started_at = now
    review.execution_attempt = execution.attempt
    review.status = ReviewStatus.RUNNING
    for node_id in ("worker-claim", "resolve-provider"):
        step = _step(db, execution.id, node_id)
        if step.status == ReviewNodeStatus.PENDING.value:
            _start_step(step, now)
            _add_event(db, execution, event_type="node_started", node_id=node_id,
                       level="info", message=f"{node_id} started.", occurred_at=now)
        if node_id == "worker-claim":
            _finish_step(step, ReviewNodeStatus.COMPLETED.value, now, summary="Worker claimed the pending review.")
            _add_event(db, execution, event_type="node_completed", node_id=node_id,
                       level="success", message="Worker claimed the pending review.", occurred_at=now)
        else:
            break
    _add_event(db, execution, event_type="execution_started", node_id=None, level="info",
               message=f"Execution attempt {execution.attempt} started.", occurred_at=now)
    db.commit()
    db.refresh(execution)
    return execution


def start_node(db: Session, execution: ReviewExecution, node_id: str, *, message: str | None = None) -> None:
    step = _step(db, execution.id, node_id)
    if step.status != ReviewNodeStatus.PENDING.value:
        if step.status == ReviewNodeStatus.RUNNING.value:
            return
        raise ValueError(f"Cannot start node '{node_id}' from status '{step.status}'")
    now = _now()
    _start_step(step, now)
    _add_event(db, execution, event_type="node_started", node_id=node_id, level="info",
               message=message or f"{node_id} started.", occurred_at=now)
    db.commit()


def finish_node(
    db: Session,
    execution: ReviewExecution,
    node_id: str,
    *,
    status: ReviewNodeStatus = ReviewNodeStatus.COMPLETED,
    summary: str | None = None,
    error_message: str | None = None,
    token_usage: int | None = None,
    not_applicable_reason: str | None = None,
    event_type: str | None = None,
    level: str | None = None,
    metadata: dict[str, Any] | None = None,
    message: str | None = None,
    commit: bool = True,
) -> None:
    step = _step(db, execution.id, node_id)
    now = _now()
    if status == ReviewNodeStatus.RUNNING:
        _start_step(step, now)
        event_type = event_type or "node_started"
    else:
        _finish_step(
            step, status.value, now, summary=summary, error_message=error_message,
            token_usage=token_usage, not_applicable_reason=not_applicable_reason,
        )
        event_type = event_type or {
            ReviewNodeStatus.COMPLETED: "node_completed",
            ReviewNodeStatus.PARTIAL: "node_partial",
            ReviewNodeStatus.FAILED: "node_failed",
            ReviewNodeStatus.SKIPPED: "node_skipped",
            ReviewNodeStatus.NOT_APPLICABLE: "node_not_applicable",
        }[status]
    event_level = level or {
        ReviewNodeStatus.RUNNING: "info",
        ReviewNodeStatus.COMPLETED: "success",
        ReviewNodeStatus.PARTIAL: "warning",
        ReviewNodeStatus.FAILED: "error",
        ReviewNodeStatus.SKIPPED: "warning",
        ReviewNodeStatus.NOT_APPLICABLE: "info",
    }[status]
    event_message = message or error_message or summary or not_applicable_reason or f"{node_id}: {status.value}."
    _add_event(
        db, execution, event_type=event_type, node_id=node_id, level=event_level,
        message=event_message, occurred_at=now, attempt=execution.attempt, metadata=metadata,
    )
    if commit:
        db.commit()


def record_engine_event(execution_id: uuid.UUID, payload: dict[str, Any], db: Session) -> None:
    """Persist an engine progress callback while it is executing, not after UI-side estimation."""
    execution = db.get(ReviewExecution, execution_id)
    if execution is None:
        raise RuntimeError("Review execution disappeared while the engine was running")
    metadata = payload.get("metadata")
    trace_id = payload.get("trace_id")
    if not trace_id and isinstance(metadata, dict):
        trace_id = metadata.get("trace_id")
    if isinstance(trace_id, str) and trace_id.strip():
        execution.trace_id = trace_id.strip()[:255]
    event_type = str(payload.get("event_type") or "log")
    node_id = str(payload.get("node_id") or "") or None
    status_name = payload.get("status")
    if status_name:
        finish_node(
            db, execution, str(node_id), status=ReviewNodeStatus(str(status_name)),
            summary=payload.get("summary"), error_message=payload.get("error_message"),
            token_usage=payload.get("token_usage"), not_applicable_reason=payload.get("not_applicable_reason"),
            event_type=event_type, level=payload.get("level"), message=payload.get("message"),
            metadata=metadata if isinstance(metadata, dict) else None,
        )
        return

    now = _coerce_datetime(payload.get("occurred_at")) or _now()
    if event_type == "node_started" and node_id:
        start_node(db, execution, node_id, message=str(payload.get("message") or ""))
        return
    _add_event(
        db, execution, event_type=event_type, node_id=node_id,
        level=str(payload.get("level") or "info"), message=str(payload.get("message") or event_type),
        occurred_at=now, attempt=execution.attempt,
        metadata=metadata if isinstance(metadata, dict) else None,
    )
    db.commit()


def complete_execution(
    db: Session,
    review: CodeReview,
    execution: ReviewExecution,
    *,
    status: ReviewExecutionStatus,
    finding_count: int,
    token_usage: int | None,
    summary: str,
    error_message: str | None = None,
) -> None:
    now = _now()
    for step in db.scalars(select(ReviewExecutionStep).where(ReviewExecutionStep.execution_id == execution.id)).all():
        if step.status == ReviewNodeStatus.PENDING.value:
            node = next((item for item in get_default_review_workflow().nodes if item.id == step.node_id), None)
            if node is not None and node.optional:
                _finish_step(step, ReviewNodeStatus.NOT_APPLICABLE.value, now,
                             not_applicable_reason=node.not_applicable_when or "Optional step was not required.")
            else:
                _finish_step(step, ReviewNodeStatus.SKIPPED.value, now,
                             not_applicable_reason="The execution path did not reach this node.")
            _add_event(
                db, execution, event_type="node_not_applicable" if step.status == ReviewNodeStatus.NOT_APPLICABLE.value else "node_skipped",
                node_id=step.node_id, level="info", message=step.not_applicable_reason or "Node was not reached.",
                occurred_at=now, attempt=execution.attempt,
            )
    persist_step = _step(db, execution.id, "persist-review")
    _finish_step(persist_step, ReviewNodeStatus.COMPLETED.value, now, summary=f"Persisted {finding_count} finding(s).")
    _add_event(db, execution, event_type="node_completed", node_id="persist-review", level="success",
               message=f"Persisted {finding_count} finding(s).", occurred_at=now, attempt=execution.attempt)

    execution.status = status.value
    execution.completed_at = now
    execution.duration_ms = _duration_ms(execution.started_at, now)
    execution.token_usage = token_usage
    execution.finding_count = finding_count
    execution.error_message = error_message
    review.status = {
        ReviewExecutionStatus.COMPLETED: ReviewStatus.COMPLETED,
        ReviewExecutionStatus.PARTIAL: ReviewStatus.PARTIAL,
    }[status]
    review.total_findings = finding_count
    review.total_token_usage = token_usage
    review.completed_at = now
    review.summary = summary
    review.error_message = error_message
    _add_event(db, execution,
               event_type="execution_partial" if status == ReviewExecutionStatus.PARTIAL else "execution_completed",
               node_id=None,
               level="warning" if status == ReviewExecutionStatus.PARTIAL else "success",
               message=summary, occurred_at=now, attempt=execution.attempt)
    db.commit()


def fail_execution(db: Session, review: CodeReview, execution: ReviewExecution, error_message: str) -> None:
    now = _now()
    steps = db.scalars(select(ReviewExecutionStep).where(ReviewExecutionStep.execution_id == execution.id)).all()
    for step in steps:
        if step.node_id == "mark-review-failed":
            continue
        if step.status == ReviewNodeStatus.RUNNING.value:
            _finish_step(step, ReviewNodeStatus.FAILED.value, now, error_message=error_message)
            _add_event(db, execution, event_type="node_failed", node_id=step.node_id, level="error",
                       message=error_message, occurred_at=now, attempt=execution.attempt)
        elif step.status == ReviewNodeStatus.PENDING.value:
            _finish_step(step, ReviewNodeStatus.SKIPPED.value, now,
                         not_applicable_reason="Execution stopped before this node ran.")
            _add_event(db, execution, event_type="node_skipped", node_id=step.node_id, level="warning",
                       message=step.not_applicable_reason or "Execution stopped before this node ran.",
                       occurred_at=now, attempt=execution.attempt)
    failure_step = _step(db, execution.id, "mark-review-failed")
    _finish_step(failure_step, ReviewNodeStatus.COMPLETED.value, now, summary="Worker marked the review as failed.")
    _add_event(db, execution, event_type="node_completed", node_id="mark-review-failed", level="success",
               message="Worker marked the review as failed.", occurred_at=now, attempt=execution.attempt)
    execution.status = ReviewExecutionStatus.FAILED.value
    execution.completed_at = now
    execution.duration_ms = _duration_ms(execution.started_at, now)
    execution.error_message = error_message
    review.status = ReviewStatus.FAILED
    review.completed_at = now
    review.error_message = error_message
    _add_event(db, execution, event_type="execution_failed", node_id=None, level="error",
               message=error_message, occurred_at=now, attempt=execution.attempt)
    db.commit()


def _seed_steps(db: Session, execution: ReviewExecution, review: CodeReview) -> None:
    request_time = review.created_at or _now()
    for node in get_default_review_workflow().nodes:
        status = ReviewNodeStatus.COMPLETED.value if node.id == "review-request" else ReviewNodeStatus.PENDING.value
        db.add(ReviewExecutionStep(
            execution_id=execution.id,
            node_id=node.id,
            status=status,
            started_at=request_time if node.id == "review-request" else None,
            completed_at=request_time if node.id == "review-request" else None,
            duration_ms=0 if node.id == "review-request" else None,
            summary="Review request accepted." if node.id == "review-request" else None,
        ))


def _step(db: Session, execution_id: uuid.UUID, node_id: str) -> ReviewExecutionStep:
    step = db.scalar(select(ReviewExecutionStep).where(
        ReviewExecutionStep.execution_id == execution_id,
        ReviewExecutionStep.node_id == node_id,
    ))
    if step is None:
        raise ValueError(f"Unknown execution node '{node_id}'")
    return step


def _start_step(step: ReviewExecutionStep, at: datetime) -> None:
    step.status = ReviewNodeStatus.RUNNING.value
    step.started_at = at
    step.completed_at = None
    step.duration_ms = None
    step.error_message = None
    step.not_applicable_reason = None


def _finish_step(
    step: ReviewExecutionStep,
    status: str,
    at: datetime,
    *,
    summary: str | None = None,
    error_message: str | None = None,
    token_usage: int | None = None,
    not_applicable_reason: str | None = None,
) -> None:
    step.status = status
    step.completed_at = at
    step.duration_ms = _duration_ms(step.started_at, at) if step.started_at else None
    step.summary = summary
    step.error_message = error_message
    step.token_usage = token_usage
    step.not_applicable_reason = not_applicable_reason


def _add_event(
    db: Session,
    execution: ReviewExecution,
    *,
    event_type: str,
    node_id: str | None,
    level: str,
    message: str,
    occurred_at: datetime,
    attempt: int | None = None,
    metadata: dict[str, Any] | None = None,
) -> None:
    execution.updated_at = occurred_at
    db.add(ReviewExecutionEventRecord(
        execution_id=execution.id,
        node_id=node_id,
        event_type=event_type,
        occurred_at=occurred_at,
        level=level,
        message=message[:4000],
        attempt=attempt,
        event_metadata=metadata or {},
    ))


def _duration_ms(started_at: datetime | None, completed_at: datetime) -> int | None:
    if started_at is None:
        return None
    return max(0, int((completed_at - started_at).total_seconds() * 1000))


def _coerce_datetime(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=UTC)
    if isinstance(value, str):
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)
        except ValueError:
            return None
    return None


def _now() -> datetime:
    return datetime.now(UTC)
