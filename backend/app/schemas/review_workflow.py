from datetime import datetime
from enum import StrEnum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class WorkflowNodeCategory(StrEnum):
    TRIGGER = "trigger"
    WORKER = "worker"
    INGESTION = "ingestion"
    CONTEXT = "context"
    REVIEW = "review"
    TOOLING = "tooling"
    VALIDATION = "validation"
    PERSISTENCE = "persistence"


class WorkflowEdgeKind(StrEnum):
    SEQUENTIAL = "sequential"
    CONDITIONAL = "conditional"
    LOOP = "loop"


class ReviewNodeStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    PARTIAL = "partial"
    FAILED = "failed"
    SKIPPED = "skipped"
    NOT_APPLICABLE = "not_applicable"


class ReviewExecutionStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    PARTIAL = "partial"
    FAILED = "failed"


class ReviewWorkflowNode(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    type: str
    category: WorkflowNodeCategory
    name: str
    description: str
    execution_mode: Literal["single", "sequential_group", "model_driven_loop"] = "single"
    optional: bool = False
    not_applicable_when: str | None = None
    parallel_group: str | None = None
    position: dict[str, int] = Field(default_factory=dict)
    details: tuple[str, ...] = ()


class ReviewWorkflowEdge(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    source_id: str
    target_id: str
    kind: WorkflowEdgeKind = WorkflowEdgeKind.SEQUENTIAL
    label: str | None = None
    condition: str | None = None


class ReviewWorkflowDefinition(BaseModel):
    model_config = ConfigDict(frozen=True)

    workflow_id: str
    version: str
    name: str
    description: str
    nodes: tuple[ReviewWorkflowNode, ...]
    edges: tuple[ReviewWorkflowEdge, ...]


class ReviewExecutionSummary(BaseModel):
    execution_id: str
    workflow_id: str
    workflow_version: str
    pull_request_id: str
    pull_request_number: int
    pull_request_title: str
    head_sha: str
    model: str | None = None
    trace_id: str | None = None
    trace_url: str | None = None
    status: ReviewExecutionStatus
    started_at: datetime | None = None
    completed_at: datetime | None = None
    duration_ms: int | None = None
    token_usage: int | None = None
    finding_count: int | None = None
    error_message: str | None = None
    updated_at: datetime | None = None


class ReviewNodeResult(BaseModel):
    execution_id: str
    node_id: str
    status: ReviewNodeStatus
    attempt: int = 1
    started_at: datetime | None = None
    completed_at: datetime | None = None
    duration_ms: int | None = None
    token_usage: int | None = None
    summary: str | None = None
    error_message: str | None = None
    not_applicable_reason: str | None = None


class ReviewExecutionEvent(BaseModel):
    event_id: str
    execution_id: str
    node_id: str | None = None
    event_type: Literal[
        "execution_started", "node_started", "node_completed", "node_partial", "node_failed",
        "node_not_applicable", "node_skipped", "tool_call", "log", "execution_completed", "execution_partial",
        "execution_failed",
    ]
    occurred_at: datetime
    level: Literal["info", "success", "warning", "error"] = "info"
    message: str
    message_truncated: bool = False
    attempt: int | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class ReviewExecutionDetail(BaseModel):
    execution: ReviewExecutionSummary
    workflow: ReviewWorkflowDefinition
    node_results: list[ReviewNodeResult]
    events: list[ReviewExecutionEvent]
    events_next_cursor: str | None = None
