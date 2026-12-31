import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { LoadingComponent } from '../../../../shared/components/loading/loading.component';
import { MaterialUiModule } from '../../../../shared/material-ui.module';
import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';

import { PullRequestDataService } from '../../../pull-requests/services/pull-request-data.service';
import {
  ReviewExecutionDetail,
  ReviewExecutionEvent,
  ReviewNodeResult,
  ReviewNodeStatus,
  ReviewWorkflowDefinition,
  ReviewWorkflowEdge,
  ReviewWorkflowNode,
} from '../../models/review-workflow.models';
import { ReviewExecutionDataService } from '../../services/review-execution-data.service';

type GraphStatus = 'ready' | 'pending' | 'running' | 'completed' | 'partial' | 'failed';
type GraphFilter = 'all' | 'ai' | 'system';

interface GraphNode extends ReviewWorkflowNode {
  status: ReviewNodeStatus;
  icon: string;
  x: number;
  y: number;
  result: ReviewNodeResult | null;
}

interface GraphEdge extends ReviewWorkflowEdge {
  from: string;
  to: string;
}

@Component({
  selector: 'app-dependency-graph-page',
  standalone: true,
  imports: [IconComponent, LoadingComponent, MaterialUiModule, CommonModule],
  templateUrl: './dependency-graph-page.component.html',
  styleUrl: './dependency-graph-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DependencyGraphPageComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly pullRequestData = inject(PullRequestDataService);
  private readonly executionData = inject(ReviewExecutionDataService);
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private refreshInProgress = false;
  private olderEventsLoaded = false;
  private requestSequence = 0;

  readonly pullRequests = this.pullRequestData.pullRequests;
  readonly pullRequestsError = this.pullRequestData.error;
  readonly workflow = signal<ReviewWorkflowDefinition | null>(null);
  readonly execution = signal<ReviewExecutionDetail | null>(null);
  readonly events = signal<ReviewExecutionEvent[]>([]);
  readonly eventsNextCursor = signal<string | null>(null);
  readonly selectedPullRequestId = signal('');
  readonly selectedReviewId = signal<string | null>(null);
  readonly selectedNodeId = signal('');
  readonly selectedFilter = signal<GraphFilter>('all');
  readonly showExecution = signal(false);
  readonly loading = signal(true);
  readonly loadingOlderEvents = signal(false);
  readonly creatingReview = signal(false);
  readonly error = signal<string | null>(null);
  readonly executionNotFound = signal(false);
  readonly lastUpdatedAt = signal<string | null>(null);
  readonly lastCheckedAt = signal<string | null>(null);
  readonly isStale = signal(false);
  readonly staleReason = signal<string | null>(null);
  readonly workflowVersionMismatch = signal(false);
  readonly workflowVersionMessage = signal<string | null>(null);

  readonly graphStatus = computed<GraphStatus>(() => this.execution()?.execution.status ?? 'ready');
  readonly nodes = computed<GraphNode[]>(() => {
    const workflow = this.workflow();
    if (!workflow) return [];
    const results = new Map((this.execution()?.node_results ?? []).map((result) => [result.node_id, result]));
    const minX = Math.min(...workflow.nodes.map((node) => node.position['x'] ?? 40));
    const minY = Math.min(...workflow.nodes.map((node) => node.position['y'] ?? 250));
    return workflow.nodes.map((node) => ({
      ...node,
      x: 20 + ((node.position['x'] ?? 40) - minX) * .82,
      y: 20 + ((node.position['y'] ?? 250) - minY) * .75,
      icon: this.iconFor(node.category),
      result: results.get(node.id) ?? null,
      status: results.get(node.id)?.status ?? 'pending',
    }));
  });
  readonly edges = computed<GraphEdge[]>(() => (this.workflow()?.edges ?? []).map((edge) => ({
    ...edge,
    from: edge.source_id,
    to: edge.target_id,
  })));
  readonly selectedNode = computed(() => {
    const visible = this.nodes().filter((node) => this.nodeVisible(node));
    return visible.find((node) => node.id === this.selectedNodeId()) ?? visible[0] ?? null;
  });
  readonly completedNodeCount = computed(() => this.nodes().filter((node) => node.status === 'completed').length);
  readonly selectedNodeIncomingCount = computed(() => this.edges().filter((edge) => edge.to === this.selectedNodeId()).length);
  readonly selectedNodeOutgoingCount = computed(() => this.edges().filter((edge) => edge.from === this.selectedNodeId()).length);
  readonly selectedPullRequest = computed(() => this.pullRequests().find((item) => item.id === this.selectedPullRequestId()) ?? null);
  readonly graphWidth = computed(() => Math.max(260, ...this.nodes().map((node) => node.x + 196)));
  readonly graphHeight = computed(() => Math.max(108, ...this.nodes().map((node) => node.y + 88)));

  async ngOnInit(): Promise<void> {
    this.loading.set(true);
    const [workflowResult] = await Promise.allSettled([
      this.executionData.loadWorkflow(),
      this.pullRequestData.loadFromBackend(),
    ] as const);
    if (workflowResult.status === 'fulfilled') {
      this.workflow.set(workflowResult.value);
      this.selectedNodeId.set(workflowResult.value.nodes[0]?.id ?? '');
    } else {
      this.error.set('Không tải được workflow definition từ backend.');
    }

    const params = this.route.snapshot.queryParamMap;
    const requestedReviewId = params.get('reviewId');
    const requestedPullRequestId = params.get('pullRequestId');
    const pullRequest = this.pullRequests().find((item) => item.id === requestedPullRequestId)
      ?? this.pullRequests().find((item) => item.latestReviewId === requestedReviewId)
      ?? this.pullRequests().find((item) => item.latestReviewId)
      ?? null;
    if (pullRequest) {
      this.selectedPullRequestId.set(pullRequest.id);
      const reviewId = requestedReviewId ?? pullRequest.latestReviewId;
      if (reviewId) {
        this.selectedReviewId.set(reviewId);
        await this.refreshExecution();
      }
    }
    this.loading.set(false);
  }

  ngOnDestroy(): void {
    this.stopPolling();
  }

  async selectPullRequest(pullRequestId: string): Promise<void> {
    this.requestSequence += 1;
    this.refreshInProgress = false;
    this.stopPolling();
    this.selectedPullRequestId.set(pullRequestId);
    this.execution.set(null);
    this.events.set([]);
    this.eventsNextCursor.set(null);
    this.error.set(null);
    this.executionNotFound.set(false);
    this.lastUpdatedAt.set(null);
    this.lastCheckedAt.set(null);
    this.isStale.set(false);
    this.staleReason.set(null);
    this.workflowVersionMismatch.set(false);
    this.workflowVersionMessage.set(null);
    this.olderEventsLoaded = false;
    const pullRequest = this.selectedPullRequest();
    if (!pullRequest?.latestReviewId) {
      this.selectedReviewId.set(null);
      return;
    }
    this.selectedReviewId.set(pullRequest.latestReviewId);
    await this.refreshExecution();
  }

  async runReview(): Promise<void> {
    const pullRequest = this.selectedPullRequest();
    if (!pullRequest || this.creatingReview() || ['pending', 'running'].includes(this.graphStatus())) return;
    const requestedPullRequestId = pullRequest.id;
    this.creatingReview.set(true);
    this.error.set(null);
    try {
      const result = await this.pullRequestData.createAiReview({
        repositoryId: pullRequest.repositoryId,
        pullRequestId: pullRequest.id,
        pullRequestNumber: pullRequest.number,
        baseSha: pullRequest.baseSha,
        headSha: pullRequest.headSha,
      });
      if (this.selectedPullRequestId() !== requestedPullRequestId) {
        await this.pullRequestData.loadFromBackend();
        return;
      }
      this.requestSequence += 1;
      this.refreshInProgress = false;
      this.stopPolling();
      this.execution.set(null);
      this.events.set([]);
      this.eventsNextCursor.set(null);
      this.olderEventsLoaded = false;
      this.selectedReviewId.set(result.reviewId);
      this.executionNotFound.set(false);
      this.workflowVersionMismatch.set(false);
      this.workflowVersionMessage.set(null);
      this.lastUpdatedAt.set(null);
      this.isStale.set(false);
      this.staleReason.set(null);
      await this.refreshExecution();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Không tạo được review.');
    } finally {
      this.creatingReview.set(false);
    }
  }

  async loadOlderEvents(): Promise<void> {
    const reviewId = this.selectedReviewId();
    const cursor = this.eventsNextCursor();
    if (!reviewId || !cursor || this.loadingOlderEvents()) return;
    const requestSequence = this.requestSequence;
    this.loadingOlderEvents.set(true);
    try {
      const page = await this.executionData.loadExecution(reviewId, { eventsCursor: cursor, eventsLimit: 100 });
      if (requestSequence !== this.requestSequence || reviewId !== this.selectedReviewId()) return;
      this.execution.set(page);
      this.events.set(this.mergeEvents(this.events(), page.events));
      this.eventsNextCursor.set(page.events_next_cursor);
      this.olderEventsLoaded = true;
      this.lastUpdatedAt.set(page.execution.updated_at);
      this.lastCheckedAt.set(new Date().toISOString());
      this.isStale.set(false);
      this.staleReason.set(null);
      this.error.set(null);
    } catch (error) {
      if (requestSequence !== this.requestSequence || reviewId !== this.selectedReviewId()) return;
      this.error.set(error instanceof Error ? error.message : 'Không tải thêm được execution events.');
      this.isStale.set(true);
      this.staleReason.set('Không tải được trang events mới hơn.');
    } finally {
      this.loadingOlderEvents.set(false);
    }
  }

  async refreshExecution(): Promise<void> {
    const reviewId = this.selectedReviewId();
    if (!reviewId || this.refreshInProgress) return;
    const requestSequence = this.requestSequence;
    this.refreshInProgress = true;
    this.executionNotFound.set(false);
    try {
      const detail = await this.executionData.loadExecution(reviewId, { eventsLimit: 100 });
      if (requestSequence !== this.requestSequence || reviewId !== this.selectedReviewId()) return;
      if (detail.execution.pull_request_id !== this.selectedPullRequestId()) {
        throw new Error('Execution này không thuộc pull request đang chọn.');
      }
      this.execution.set(detail);
      this.workflow.set(detail.workflow);
      this.events.set(this.mergeEvents(this.events(), detail.events));
      if (!this.olderEventsLoaded) this.eventsNextCursor.set(detail.events_next_cursor);
      if (!this.selectedNodeId() && detail.workflow.nodes.length) this.selectedNodeId.set(detail.workflow.nodes[0].id);
      this.lastUpdatedAt.set(detail.execution.updated_at);
      this.lastCheckedAt.set(new Date().toISOString());
      const backendUpdatedAt = detail.execution.updated_at ? new Date(detail.execution.updated_at).getTime() : 0;
      const stillRunning = detail.execution.status === 'pending' || detail.execution.status === 'running';
      const updateAgeMs = backendUpdatedAt ? Date.now() - backendUpdatedAt : Number.POSITIVE_INFINITY;
      const stale = stillRunning && updateAgeMs > 30_000;
      this.isStale.set(stale);
      this.staleReason.set(stale ? 'Worker has not recorded an execution update for over 30 seconds.' : null);
      this.workflowVersionMismatch.set(false);
      this.workflowVersionMessage.set(null);
      this.error.set(null);
      if (detail.execution.status === 'pending' || detail.execution.status === 'running') this.schedulePolling();
      else this.stopPolling();
    } catch (error) {
      if (requestSequence !== this.requestSequence || reviewId !== this.selectedReviewId()) return;
      const status = (error as Error & { status?: number }).status;
      if (status === 404) {
        this.executionNotFound.set(true);
        this.execution.set(null);
        this.events.set([]);
        this.eventsNextCursor.set(null);
        this.error.set(null);
        this.lastUpdatedAt.set(null);
        this.isStale.set(false);
        this.staleReason.set(null);
        this.stopPolling();
      } else if (status === 409) {
        this.workflowVersionMismatch.set(true);
        this.workflowVersionMessage.set(error instanceof Error ? error.message : 'Execution dùng workflow version không khả dụng.');
        this.execution.set(null);
        this.events.set([]);
        this.eventsNextCursor.set(null);
        this.error.set(null);
        this.lastUpdatedAt.set(null);
        this.isStale.set(false);
        this.staleReason.set(null);
        this.stopPolling();
      } else {
        this.error.set(error instanceof Error ? error.message : 'Không tải được execution.');
        this.lastCheckedAt.set(new Date().toISOString());
        this.isStale.set(true);
        this.staleReason.set('API refresh failed; displayed execution data may be out of date.');
        this.stopPolling();
      }
    } finally {
      if (requestSequence === this.requestSequence) this.refreshInProgress = false;
    }
  }

  selectNode(id: string): void { this.selectedNodeId.set(id); }

  edgePath(edge: GraphEdge): string {
    const nodes = this.nodes();
    const source = nodes.find((node) => node.id === edge.from);
    const target = nodes.find((node) => node.id === edge.to);
    if (!source || !target) return '';
    const sx = source.x + 176;
    const sy = source.y + 34;
    const tx = target.x;
    const ty = target.y + 34;
    const curve = Math.max(45, Math.abs(tx - sx) * .38);
    return `M ${sx} ${sy} C ${sx + curve} ${sy}, ${tx - curve} ${ty}, ${tx} ${ty}`;
  }

  nodeVisible(node: GraphNode): boolean {
    const filter = this.selectedFilter();
    return filter === 'all' || (filter === 'ai' && node.category === 'review') || (filter === 'system' && node.category !== 'review');
  }

  setFilter(filter: GraphFilter): void {
    this.selectedFilter.set(filter);
    if (!this.nodes().some((node) => node.id === this.selectedNodeId() && this.nodeVisible(node))) {
      this.selectedNodeId.set(this.nodes().find((node) => this.nodeVisible(node))?.id ?? '');
    }
  }

  edgeVisible(edge: GraphEdge): boolean {
    const nodes = this.nodes();
    return nodes.some((node) => node.id === edge.from && this.nodeVisible(node))
      && nodes.some((node) => node.id === edge.to && this.nodeVisible(node));
  }

  edgeActive(edge: GraphEdge): boolean {
    const target = this.nodes().find((node) => node.id === edge.to);
    const source = this.nodes().find((node) => node.id === edge.from);
    if (edge.condition === 'snapshot_download_succeeded') return source?.status === 'completed';
    if (edge.condition === 'snapshot_download_failed') return source?.status === 'failed';
    if (edge.condition === 'model_requests_registered_tool') {
      return !!target && !['pending', 'not_applicable', 'skipped'].includes(target.status);
    }
    if (edge.condition === 'worker_pipeline_raises') return target?.status === 'completed';
    if (edge.condition === 'reviewers_finished_or_failed') {
      return !!source && ['completed', 'partial', 'failed'].includes(source.status);
    }
    return !!target && target.status !== 'pending' && target.status !== 'skipped' && target.status !== 'not_applicable';
  }

  selectEvent(event: ReviewExecutionEvent): void {
    if (event.node_id && this.workflow()?.nodes.some((node) => node.id === event.node_id)) {
      this.selectedNodeId.set(event.node_id);
    }
  }

  nodeLabel(status: ReviewNodeStatus): string {
    return ({
      pending: 'Not run', running: 'Running', completed: 'Completed', partial: 'Partial',
      failed: 'Failed', skipped: 'Skipped', not_applicable: 'Not applicable',
    })[status];
  }

  nodeIcon(status: ReviewNodeStatus): string {
    return ({ pending: '○', running: 'circle-dashed', completed: 'check', partial: '!', failed: 'close', skipped: '–', not_applicable: '◇' })[status];
  }

  eventNodeName(event: ReviewExecutionEvent): string {
    if (!event.node_id) return 'Execution';
    return this.workflow()?.nodes.find((node) => node.id === event.node_id)?.name ?? event.node_id;
  }

  formatDuration(durationMs: number | null): string {
    if (durationMs === null || durationMs === undefined) return '—';
    return durationMs < 1000 ? `${durationMs} ms` : `${(durationMs / 1000).toFixed(1)} s`;
  }

  formatDate(value: string | null): string {
    return value ? new Date(value).toLocaleString() : '—';
  }

  reviewHistoryUrl(): string | null {
    const execution = this.execution()?.execution;
    if (!execution) return null;
    return `/review-history?pullRequestId=${encodeURIComponent(execution.pull_request_id)}&reviewId=${encodeURIComponent(this.selectedReviewId() ?? '')}`;
  }

  trackEvent(_: number, event: ReviewExecutionEvent): string { return event.event_id; }

  private mergeEvents(existing: ReviewExecutionEvent[], incoming: ReviewExecutionEvent[]): ReviewExecutionEvent[] {
    const byId = new Map(existing.map((event) => [event.event_id, event]));
    for (const event of incoming) byId.set(event.event_id, event);
    return [...byId.values()].sort((left, right) => left.occurred_at.localeCompare(right.occurred_at));
  }

  private schedulePolling(): void {
    this.stopPolling();
    this.pollTimer = setTimeout(() => {
      void this.refreshExecution();
    }, 2000);
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  private iconFor(category: ReviewWorkflowNode['category']): string {
    return ({
      trigger: 'arrow-up-right', worker: 'settings', ingestion: 'arrow-down', context: 'file', review: 'brain', tooling: 'search',
      validation: 'check', persistence: 'square',
    })[category];
  }
}
