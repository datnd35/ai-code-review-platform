# Review Workflow Definition and Execution Contract v1

> Status: Phase 1 contract and Phase 2 execution records implemented in the backend on 2026-12-19.
> Workflow ID: `pull-request-review` · Version: `1.0.0`

## Purpose

This document and `GET /api/v1/review-workflows/default` define the graph shown by the Dependency Graph screen. The graph describes the current backend/engine review path; it is not the editable localStorage workflow in `features/review-pipeline`. Each API-created review now gets a persisted execution attempt; the worker updates node records and events as it runs.

## Runtime topology confirmed from source

The topology was checked against:

- `backend/app/api/v1/endpoints/code_reviews.py`: accepts the review request and validates PR/SHA values.
- `backend/app/worker.py` and `backend/app/services/review_runner.py`: polls pending reviews, resolves provider settings, fetches the diff, attempts a repository snapshot, invokes the engine, and persists findings/status.
- `ai-agent-engine/src/agent_engine/harness/agent_runner.py`: conditionally registers repository tools when `repo_root` exists and executes tool calls.
- `ai-agent-engine/src/agent_engine/agents/review_agent.py`: builds context, processes Logic → Security → Quality prompts sequentially, optionally runs model-requested tool calls, and validates the combined findings.
- `ai-agent-engine/src/agent_engine/context/context_builder.py` and `validators/review_validator.py`: build diff-first context and validate finding evidence/schema.

### Nodes in v1

| ID | Runtime operation | Applicability / behavior |
|---|---|---|
| `review-request` | API creates a pending `CodeReview` after PR/repository/SHA checks | Required |
| `worker-claim` | Worker claims pending rows and changes status to running | Required |
| `resolve-provider` | Load active LLM provider settings | Required; missing settings fail the run |
| `fetch-pr-diff` | Fetch the PR diff | Required; empty/unavailable diff fails the run |
| `repository-snapshot` | Download and safely extract source at head SHA | Optional; failure falls back to diff-only review |
| `context-builder` | Parse diff, changed files/lines and apply context budget | Required |
| `review-agents` | Logic, Security, Quality prompts, in that order | Required; sequential today, not parallel |
| `repository-tools` | Execute `get_file_content`, `search_symbol`, or `find_related_tests` requested by the model | Optional model-driven loop; unavailable without snapshot/tool-capable provider; max 5 rounds per reviewer |
| `validate-findings` | Validate schema, file/line, exact added-line evidence and duplicates | Required |
| `persist-review` | Persist findings and update `CodeReview` metadata/status | Required |
| `mark-review-failed` | Worker exception handler records failed status and bounded error message | Conditional worker-level error route |

There is no severity gate or GitHub comment publishing stage in the current worker path. The UI must not show those as executed nodes in v1. The screenshot's three parallel reviewers are also not accurate for the current runtime; the agent invokes them sequentially.

Repository context is not preloaded as conventions/dependency hints by the worker. The snapshot only makes bounded repository tools available to the model. This distinction is reflected in the node descriptions.

## Graph rules

- `workflow_id` is the stable logical identity. `version` is semantic (`MAJOR.MINOR.PATCH`); a change to node IDs, meaning, order, or conditional behavior requires at least a minor version bump. Breaking field changes require a major version bump.
- `node.id` and `edge.id` are stable identifiers and are the keys used by execution DTOs. Display names and canvas positions can change without changing identity.
- `execution_mode` is `single`, `sequential_group`, or `model_driven_loop`. `parallel_group` is reserved for runtime-parallel stages and is `null` in v1.
- An optional node that does not run for a specific review has node status `not_applicable` and a `not_applicable_reason`. It is distinct from `pending` (not run yet) and `skipped` (a required downstream step was not reached, typically after an earlier failure).
- Conditional edges carry a stable `condition` key and a user-facing `label`. A loop edge marks the model/tool round-trip; it is not a parallel edge.
- `position` is presentation metadata only. It is not execution order; edges and `execution_mode` define topology.

## Implemented API

### `GET /api/v1/review-workflows/default`

Returns the current `ReviewWorkflowDefinition` DTO, including `workflow_id`, `version`, nodes, edges, applicability rules and layout metadata. No query parameters or request body are required. FastAPI publishes the typed response in OpenAPI.

Example node shape:

```json
{
  "id": "review-agents",
  "type": "run_reviewers",
  "category": "review",
  "name": "Review Agents",
  "description": "ReviewAgent invokes Logic, Security and Quality prompts in this order; they are sequential today.",
  "execution_mode": "sequential_group",
  "optional": false,
  "not_applicable_when": null,
  "parallel_group": null,
  "position": {"x": 1630, "y": 250},
  "details": ["Logic reviewer", "Security reviewer", "Quality reviewer"]
}
```

## Persisted execution records (Phase 2)

- `review_executions` pins each attempt to `workflow_id` and `workflow_version`; retries create a new attempt and new execution ID.
- `review_execution_steps` stores one status/timing/usage/summary/error record per workflow node and attempt.
- `review_execution_events` stores ordered execution, node and tool-call events. Events carry the execution ID and attempt so older retry activity cannot be mixed into the newest run.
- Durations are recorded by the worker/engine from node start and finish timestamps. The UI does not infer elapsed time.
- Optional steps that do not run are `not_applicable`; required nodes bypassed after an early failure are `skipped`. Failed stages remain `failed`, even when the review continues as `partial`.
- Overall review status is `completed` only when the path succeeds, `partial` when recoverable stages failed (for example, the optional snapshot or a reviewer), and `failed` when the worker cannot finish the review path.

## Typed execution DTO contract

These schemas are used by the persisted execution-detail response.

### `ReviewExecutionSummary`

- Identity: `execution_id`, `workflow_id`, `workflow_version`.
- PR context: `pull_request_id`, `pull_request_number`, `pull_request_title`, `head_sha`.
- Lifecycle: `status` (`pending`, `running`, `completed`, `partial`, `failed`), `started_at`, `completed_at`, `duration_ms`, `error_message`.
- Metrics: nullable `token_usage` and `finding_count`; `null` means not available, not zero.

### `ReviewNodeResult`

- `execution_id`, stable `node_id`, `status`, `attempt`.
- Optional start/end timestamps, duration, token usage, summary and error.
- For an inapplicable optional node use `status: "not_applicable"` and provide `not_applicable_reason`; keep duration/usage null.

### `ReviewExecutionEvent`

- `event_id`, `execution_id`, optional `node_id`, `event_type`, `occurred_at`, level, message, optional attempt and structured metadata.
- Events include execution/node start, node completion/partial/failure/not-applicable/skipped, tool call, log and execution terminal events.
- Metadata must be bounded and sanitized; never include credentials or raw secrets.

## Runtime endpoint

`GET /api/v1/code-reviews/{review_id}/execution` returns the latest attempt's summary, pinned workflow definition, node results and an ordered event page. Pass `?attempt=N` to inspect an older retry; `events_limit` accepts 1–500 (default 100), and `events_cursor` with the previous response's `events_next_cursor` loads older events. Run creation continues to use `POST /api/v1/code-reviews`. Streaming (SSE/WebSocket) is deferred; clients can poll this endpoint while status is `pending` or `running`.

## Remaining runtime considerations

- The execution endpoint is queryable, but live graph visualization/polling integration is a later UI phase.
- Historic execution versions other than the currently registered workflow version return `409` until their corresponding definition is made available.
