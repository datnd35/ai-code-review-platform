from app.schemas.review_workflow import (
    ReviewWorkflowDefinition,
    ReviewWorkflowEdge,
    ReviewWorkflowNode,
    WorkflowEdgeKind,
    WorkflowNodeCategory,
)


DEFAULT_REVIEW_WORKFLOW = ReviewWorkflowDefinition(
    workflow_id="pull-request-review",
    version="1.0.0",
    name="Pull Request Review",
    description=(
        "Current backend review path: worker fetches a PR diff, optionally prepares a repository snapshot, "
        "runs Logic, Security and Quality reviewers sequentially, validates findings, then persists the result."
    ),
    nodes=(
        ReviewWorkflowNode(
            id="review-request",
            type="create_code_review",
            category=WorkflowNodeCategory.TRIGGER,
            name="Review Request",
            description="The API validates the PR/SHA request and creates a pending CodeReview record.",
            position={"x": 40, "y": 250},
            details=("POST /api/v1/code-reviews", "Validates repository, PR number and current base/head SHA"),
        ),
        ReviewWorkflowNode(
            id="worker-claim",
            type="claim_pending_review",
            category=WorkflowNodeCategory.WORKER,
            name="Worker Claim",
            description="The polling worker claims pending reviews and changes the status to running.",
            position={"x": 300, "y": 250},
            details=("Polls pending CodeReview rows", "Current batch limit: 3 reviews"),
        ),
        ReviewWorkflowNode(
            id="resolve-provider",
            type="resolve_llm_provider",
            category=WorkflowNodeCategory.WORKER,
            name="Resolve LLM Provider",
            description="The worker loads the active provider settings before fetching PR source data.",
            position={"x": 560, "y": 250},
            details=("Select active OpenAI-compatible provider", "Missing configuration fails the review"),
        ),
        ReviewWorkflowNode(
            id="fetch-pr-diff",
            type="fetch_pull_request_diff",
            category=WorkflowNodeCategory.INGESTION,
            name="Fetch PR Diff",
            description="The backend fetches the current pull request diff before invoking the agent.",
            position={"x": 820, "y": 250},
            details=("Uses repository, PR number and head/base SHA", "Empty diff fails the review"),
        ),
        ReviewWorkflowNode(
            id="repository-snapshot",
            type="download_repository_snapshot",
            category=WorkflowNodeCategory.CONTEXT,
            name="Repository Snapshot",
            description="The worker attempts to download and safely extract source at the PR head SHA.",
            optional=True,
            not_applicable_when="Snapshot download/extraction is unavailable; review continues with the diff only.",
            position={"x": 1080, "y": 250},
            details=("Temporary read-only snapshot", "Snapshot failure is logged and does not stop review"),
        ),
        ReviewWorkflowNode(
            id="context-builder",
            type="build_review_context",
            category=WorkflowNodeCategory.CONTEXT,
            name="Context Builder",
            description="Builds diff-first context, parses changed files/lines, and applies a character budget.",
            position={"x": 1340, "y": 250},
            details=("ContextBuilder", "Changed file/line metadata", "Related repository context is not preloaded by the worker"),
        ),
        ReviewWorkflowNode(
            id="review-agents",
            type="run_reviewers",
            category=WorkflowNodeCategory.REVIEW,
            name="Review Agents",
            description="ReviewAgent invokes Logic, Security and Quality prompts in this order; they are sequential today.",
            execution_mode="sequential_group",
            position={"x": 1630, "y": 250},
            details=("Logic reviewer", "Security reviewer", "Quality reviewer", "Failures are collected while remaining reviewers continue"),
        ),
        ReviewWorkflowNode(
            id="repository-tools",
            type="execute_repository_tool",
            category=WorkflowNodeCategory.TOOLING,
            name="Repository Tool Loop",
            description="The model may request a repository tool during a reviewer call; ToolExecutor runs the selected registered tool.",
            execution_mode="model_driven_loop",
            optional=True,
            not_applicable_when="No repository snapshot, provider has no tool-call support, or the model returns a final answer without a tool call.",
            position={"x": 1630, "y": 440},
            details=("get_file_content", "search_symbol", "find_related_tests", "Maximum 5 model/tool rounds per reviewer"),
        ),
        ReviewWorkflowNode(
            id="validate-findings",
            type="validate_findings",
            category=WorkflowNodeCategory.VALIDATION,
            name="Validate Findings",
            description="Validates finding schema, severity/category, changed file/line and exact added-line evidence; removes duplicates.",
            position={"x": 1920, "y": 250},
            details=("ReviewValidator", "Unsupported evidence is rejected", "Deduplicate by file, line and normalized title"),
        ),
        ReviewWorkflowNode(
            id="persist-review",
            type="persist_review_result",
            category=WorkflowNodeCategory.PERSISTENCE,
            name="Persist Review",
            description="Persists validated findings and updates the CodeReview status and summary.",
            position={"x": 2210, "y": 250},
            details=("Store findings in review_findings", "Store status/model/summary on code_reviews", "GitHub comment publishing is not part of the current worker path"),
        ),
        ReviewWorkflowNode(
            id="mark-review-failed",
            type="mark_review_failed",
            category=WorkflowNodeCategory.PERSISTENCE,
            name="Mark Review Failed",
            description="The worker exception handler records failed status and an error message for unhandled pipeline failures.",
            position={"x": 2210, "y": 450},
            details=("Set CodeReview.status to failed", "Persist a bounded error message"),
        ),
    ),
    edges=(
        ReviewWorkflowEdge(id="request-to-worker", source_id="review-request", target_id="worker-claim"),
        ReviewWorkflowEdge(id="worker-to-provider", source_id="worker-claim", target_id="resolve-provider"),
        ReviewWorkflowEdge(id="provider-to-diff", source_id="resolve-provider", target_id="fetch-pr-diff"),
        ReviewWorkflowEdge(id="diff-to-snapshot", source_id="fetch-pr-diff", target_id="repository-snapshot"),
        ReviewWorkflowEdge(
            id="snapshot-available-to-context", source_id="repository-snapshot", target_id="context-builder",
            kind=WorkflowEdgeKind.CONDITIONAL, label="Snapshot available", condition="snapshot_download_succeeded",
        ),
        ReviewWorkflowEdge(
            id="snapshot-unavailable-to-context", source_id="repository-snapshot", target_id="context-builder",
            kind=WorkflowEdgeKind.CONDITIONAL, label="Continue with diff", condition="snapshot_download_failed",
        ),
        ReviewWorkflowEdge(id="context-to-reviewers", source_id="context-builder", target_id="review-agents"),
        ReviewWorkflowEdge(
            id="reviewers-to-tools", source_id="review-agents", target_id="repository-tools",
            kind=WorkflowEdgeKind.CONDITIONAL, label="Tool requested", condition="model_requests_registered_tool",
        ),
        ReviewWorkflowEdge(
            id="tools-back-to-reviewers", source_id="repository-tools", target_id="review-agents",
            kind=WorkflowEdgeKind.LOOP, label="Return tool result",
        ),
        ReviewWorkflowEdge(
            id="reviewers-to-validator", source_id="review-agents", target_id="validate-findings",
            kind=WorkflowEdgeKind.CONDITIONAL, label="Final reviewer response", condition="reviewers_finished_or_failed",
        ),
        ReviewWorkflowEdge(id="validator-to-persist", source_id="validate-findings", target_id="persist-review"),
        ReviewWorkflowEdge(
            id="worker-failure-route", source_id="worker-claim", target_id="mark-review-failed",
            kind=WorkflowEdgeKind.CONDITIONAL, label="Unhandled worker failure", condition="worker_pipeline_raises",
        ),
    ),
)


def get_default_review_workflow() -> ReviewWorkflowDefinition:
    """Return the versioned graph definition for the currently implemented PR review path."""
    return DEFAULT_REVIEW_WORKFLOW.model_copy(deep=True)
