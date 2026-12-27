export type WorkflowNodeCategory =
    | 'trigger'
    | 'worker'
    | 'ingestion'
    | 'context'
    | 'review'
    | 'tooling'
    | 'validation'
    | 'persistence';

export type WorkflowEdgeKind = 'sequential' | 'conditional' | 'loop';
export type ReviewNodeStatus =
    | 'pending'
    | 'running'
    | 'completed'
    | 'partial'
    | 'failed'
    | 'skipped'
    | 'not_applicable';
export type ReviewExecutionStatus = 'pending' | 'running' | 'completed' | 'partial' | 'failed';

export interface ReviewWorkflowNode {
    id: string;
    type: string;
    category: WorkflowNodeCategory;
    name: string;
    description: string;
    execution_mode: 'single' | 'sequential_group' | 'model_driven_loop';
    optional: boolean;
    not_applicable_when: string | null;
    parallel_group: string | null;
    position: Record<string, number>;
    details: string[];
}

export interface ReviewWorkflowEdge {
    id: string;
    source_id: string;
    target_id: string;
    kind: WorkflowEdgeKind;
    label: string | null;
    condition: string | null;
}

export interface ReviewWorkflowDefinition {
    workflow_id: string;
    version: string;
    name: string;
    description: string;
    nodes: ReviewWorkflowNode[];
    edges: ReviewWorkflowEdge[];
}

export interface ReviewExecutionSummary {
    execution_id: string;
    workflow_id: string;
    workflow_version: string;
    pull_request_id: string;
    pull_request_number: number;
    pull_request_title: string;
    head_sha: string;
    model: string | null;
    trace_id: string | null;
    trace_url: string | null;
    status: ReviewExecutionStatus;
    started_at: string | null;
    completed_at: string | null;
    duration_ms: number | null;
    token_usage: number | null;
    finding_count: number | null;
    error_message: string | null;
    updated_at: string | null;
}

export interface ReviewNodeResult {
    execution_id: string;
    node_id: string;
    status: ReviewNodeStatus;
    attempt: number;
    started_at: string | null;
    completed_at: string | null;
    duration_ms: number | null;
    token_usage: number | null;
    summary: string | null;
    error_message: string | null;
    not_applicable_reason: string | null;
}

export interface ReviewExecutionEvent {
    event_id: string;
    execution_id: string;
    node_id: string | null;
    event_type:
        | 'execution_started'
        | 'node_started'
        | 'node_completed'
        | 'node_partial'
        | 'node_failed'
        | 'node_not_applicable'
        | 'node_skipped'
        | 'tool_call'
        | 'log'
        | 'execution_completed'
        | 'execution_partial'
        | 'execution_failed';
    occurred_at: string;
    level: 'info' | 'success' | 'warning' | 'error';
    message: string;
    message_truncated: boolean;
    attempt: number | null;
    metadata: Record<string, unknown>;
}

export interface ReviewExecutionDetail {
    execution: ReviewExecutionSummary;
    workflow: ReviewWorkflowDefinition;
    node_results: ReviewNodeResult[];
    events: ReviewExecutionEvent[];
    events_next_cursor: string | null;
}
