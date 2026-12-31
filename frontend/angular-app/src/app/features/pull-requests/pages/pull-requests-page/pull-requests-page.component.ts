import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { MaterialUiModule } from '../../../../shared/material-ui.module';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { LoadingComponent } from '../../../../shared/components/loading/loading.component';
import { PullRequestItem } from '../../models/pull-request.model';
import { PullRequestDataService } from '../../services/pull-request-data.service';

@Component({
    selector: 'app-pull-requests-page',
    standalone: true,
    imports: [IconComponent, MaterialUiModule, DatePipe, FormsModule, LoadingComponent],
    templateUrl: './pull-requests-page.component.html',
    styleUrl: './pull-requests-page.component.css',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PullRequestsPageComponent implements OnInit {
    private readonly pullRequestDataService = inject(PullRequestDataService);
    private readonly router = inject(Router);

    readonly pullRequests = this.pullRequestDataService.pullRequests;

    readonly query = signal<string>('');
    readonly lastSyncedAt = signal<Date | null>(null);
    readonly expandedIds = signal<string[]>([]);
    readonly selectedIds = signal<string[]>([]);
    readonly filterMenuOpen = signal<boolean>(false);
    readonly syncInProgress = signal<boolean>(false);
    readonly runningReviewIds = signal<string[]>([]);
    readonly actionMessage = signal<{ type: 'info' | 'error' | 'success'; text: string } | null>(null);

    readonly loading = this.pullRequestDataService.loading;
    readonly error = this.pullRequestDataService.error;
    readonly syncing = computed<boolean>(() => this.syncInProgress() || this.loading());

    readonly statusFilter = signal<'ALL' | 'OPEN' | 'CLOSED'>('OPEN');
    readonly queueFilter = signal<'ALL' | 'NEEDS_REVIEW' | 'IN_PROGRESS' | 'REVIEWED'>('ALL');
    readonly authorFilter = signal<string>('ALL');
    readonly repositoryFilter = signal<string>('ALL');
    readonly sortBy = signal<'NEWEST' | 'OLDEST' | 'MOST_FAILED' | 'MOST_FINDINGS'>('NEWEST');

    readonly filteredPullRequests = computed<PullRequestItem[]>(() => {
        const query = this.query().trim().toLowerCase();
        const statusFilter = this.statusFilter();
        const authorFilter = this.authorFilter();
        const repositoryFilter = this.repositoryFilter();
        const queueFilter = this.queueFilter();
        const sortBy = this.sortBy();

        const filtered = this.pullRequests().filter((item: PullRequestItem) => {
            const matchQuery =
                query.length === 0 ||
                item.title.toLowerCase().includes(query) ||
                item.repository.toLowerCase().includes(query) ||
                item.latestRunTitle.toLowerCase().includes(query) ||
                item.latestCommit.toLowerCase().includes(query) ||
                `#${item.number}`.includes(query);

            const matchStatus = statusFilter === 'ALL'
                || (statusFilter === 'OPEN' && item.state === 'OPEN')
                || (statusFilter === 'CLOSED' && item.state !== 'OPEN');
            const matchAuthor = authorFilter === 'ALL' || item.author === authorFilter;
            const matchRepository = repositoryFilter === 'ALL' || item.repository === repositoryFilter;
            const reviewStatus = item.latestReviewStatus;
            const matchQueue = queueFilter === 'ALL'
                || (queueFilter === 'NEEDS_REVIEW' && item.state === 'OPEN' && !reviewStatus)
                || (queueFilter === 'IN_PROGRESS' && (reviewStatus === 'PENDING' || reviewStatus === 'RUNNING'))
                || (queueFilter === 'REVIEWED' && ['COMPLETED', 'PARTIAL', 'FAILED'].includes(reviewStatus ?? ''));

            return matchQuery && matchStatus && matchAuthor && matchRepository && matchQueue;
        });

        return filtered.slice().sort((a: PullRequestItem, b: PullRequestItem) => {
            switch (sortBy) {
                case 'OLDEST':
                    return new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
                case 'MOST_FAILED':
                    return b.resultFailed - a.resultFailed;
                case 'MOST_FINDINGS':
                    return b.resultWarnings - a.resultWarnings;
                case 'NEWEST':
                default:
                    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
            }
        });
    });

    readonly queueCounts = computed(() => {
        const pullRequests = this.pullRequests();
        return {
            open: pullRequests.filter((item) => item.state === 'OPEN').length,
            needsReview: pullRequests.filter((item) => item.state === 'OPEN' && !item.latestReviewStatus).length,
            inProgress: pullRequests.filter((item) =>
                item.latestReviewStatus === 'PENDING' || item.latestReviewStatus === 'RUNNING',
            ).length,
            reviewed: pullRequests.filter((item) =>
                ['COMPLETED', 'PARTIAL', 'FAILED'].includes(item.latestReviewStatus ?? ''),
            ).length,
        };
    });

    readonly authors = computed<string[]>(() => this.pullRequestDataService.getAuthors());
    readonly repositories = computed<string[]>(() => [...new Set(this.pullRequests().map((item) => item.repository))].sort());
    readonly selectedCount = computed<number>(() => this.selectedIds().length);
    readonly allVisibleSelected = computed<boolean>(() => {
        const visibleIds = this.filteredPullRequests().map((item) => item.id);
        return visibleIds.length > 0 && visibleIds.every((id) => this.selectedIds().includes(id));
    });

    readonly activeFilterChips = computed<Array<{ key: 'author' | 'repository' | 'queue'; label: string }>>(() => {
        const chips: Array<{ key: 'author' | 'repository' | 'queue'; label: string }> = [];

        if (this.authorFilter() !== 'ALL') {
            chips.push({ key: 'author', label: `Author: ${this.authorFilter()}` });
        }

        if (this.repositoryFilter() !== 'ALL') {
            chips.push({ key: 'repository', label: `Repo: ${this.repositoryFilter()}` });
        }

        if (this.queueFilter() !== 'ALL') {
            chips.push({ key: 'queue', label: `Queue: ${this.queueFilter().replaceAll('_', ' ')}` });
        }

        return chips;
    });

    readonly summaryText = computed<string>(() => {
        const count = this.filteredPullRequests().length;
        const total = this.pullRequests().length;
        return `Showing ${count} of ${total} pull requests`;
    });

    readonly lastUpdatedLabel = computed<string>(() => { const date = this.lastSyncedAt(); return date ? this.getRelativeTime(date) : ''; });

    async ngOnInit(): Promise<void> {
        await this.syncData();
    }

    toggleFilterMenu(): void {
        this.filterMenuOpen.set(!this.filterMenuOpen());
    }

    async syncData(): Promise<void> {
        if (this.syncInProgress()) {
            return;
        }

        this.syncInProgress.set(true);
        try {
            const result = await this.pullRequestDataService.syncFromBackend();
            if (!result) {
                await this.pullRequestDataService.loadFromBackend();
                this.actionMessage.set({ type: 'error', text: 'Sync failed. Showing the latest available pull requests.' });
                return;
            }
            await this.pullRequestDataService.loadFromBackend();
            if (!this.error()) this.lastSyncedAt.set(new Date());
        } finally {
            this.syncInProgress.set(false);
        }
    }

    isExpanded(id: string): boolean {
        return this.expandedIds().includes(id);
    }

    toggleExpanded(id: string): void {
        const expandedIds = this.expandedIds();

        if (expandedIds.includes(id)) {
            this.expandedIds.set(expandedIds.filter((item: string) => item !== id));
            return;
        }

        this.expandedIds.set([...expandedIds, id]);
    }

    clearAllFilters(): void {
        this.authorFilter.set('ALL');
        this.repositoryFilter.set('ALL');
        this.queueFilter.set('ALL');
        this.query.set('');
    }

    clearChip(key: 'author' | 'repository' | 'queue'): void {
        if (key === 'queue') {
            this.queueFilter.set('ALL');
            return;
        }

        if (key === 'repository') this.repositoryFilter.set('ALL');
        else this.authorFilter.set('ALL');
    }

    async openReview(item: PullRequestItem): Promise<void> {
        if (!item.latestReviewId) {
            return;
        }
        await this.router.navigate(['/code-reviews'], {
            queryParams: { pullRequestId: item.id, reviewId: item.latestReviewId },
        });
    }

    async runAiReview(item: PullRequestItem): Promise<void> {
        if (this.isReviewCreating(item.id)) {
            return;
        }

        this.actionMessage.set({
            type: 'info',
            text: `Creating AI review for PR #${item.number}...`,
        });
        this.runningReviewIds.set([...this.runningReviewIds(), item.id]);

        try {
            const result = await this.pullRequestDataService.createAiReview({
                repositoryId: item.repositoryId,
                pullRequestId: item.id,
                pullRequestNumber: item.number,
                baseSha: item.baseSha,
                headSha: item.headSha,
            });

            this.actionMessage.set({
                type: 'success',
                text: `AI review created (status: ${result.status?.toLowerCase() ?? 'pending'}). Opening Code Reviews...`,
            });

            await this.pullRequestDataService.loadFromBackend();
            await this.router.navigate(['/code-reviews'], {
                queryParams: {
                    pullRequestId: item.id,
                    reviewId: result.reviewId,
                },
            });
        } catch {
            this.actionMessage.set({
                type: 'error',
                text: `Failed to create AI review for PR #${item.number}. Please sync and try again.`,
            });
        } finally {
            this.runningReviewIds.set(this.runningReviewIds().filter((id: string) => id !== item.id));
        }
    }

    isReviewCreating(id: string): boolean {
        return this.runningReviewIds().includes(id);
    }

    getReviewStatusLabel(item: PullRequestItem): string {
        switch (item.latestReviewStatus) {
            case 'PENDING': return 'Queued';
            case 'RUNNING': return 'Reviewing';
            case 'COMPLETED': return 'Reviewed';
            case 'PARTIAL': return 'Partially reviewed';
            case 'FAILED': return 'Review failed';
            default: return 'No AI review';
        }
    }

    getReviewStatusClass(item: PullRequestItem): string {
        const status = item.latestReviewStatus;
        if (!status) {
            return 'idle';
        }

        return status.toLowerCase();
    }

    canRunAiReview(item: PullRequestItem): boolean {
        return !this.isReviewCreating(item.id)
            && item.latestReviewStatus !== 'PENDING'
            && item.latestReviewStatus !== 'RUNNING';
    }

    selectQueue(queue: 'ALL' | 'NEEDS_REVIEW' | 'IN_PROGRESS' | 'REVIEWED'): void {
        this.queueFilter.set(queue);
    }

    toggleSelected(id: string): void {
        this.selectedIds.update((ids) => ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id]);
    }

    toggleAllVisible(): void {
        const visibleIds = this.filteredPullRequests().map((item) => item.id);
        if (this.allVisibleSelected()) {
            this.selectedIds.update((ids) => ids.filter((id) => !visibleIds.includes(id)));
            return;
        }
        this.selectedIds.update((ids) => [...new Set([...ids, ...visibleIds])]);
    }

    clearSelection(): void {
        this.selectedIds.set([]);
    }

    formatDuration(seconds: number): string {
        if (seconds < 60) {
            return `${seconds}s`;
        }

        const minutes = Math.floor(seconds / 60);
        const remainder = seconds % 60;
        return `${minutes}m ${remainder}s`;
    }

    private getRelativeTime(date: Date): string {
        const diffMs = Date.now() - date.getTime();
        const diffSec = Math.max(0, Math.floor(diffMs / 1000));

        if (diffSec < 5) {
            return 'just now';
        }

        if (diffSec < 60) {
            return `${diffSec}s ago`;
        }

        const diffMin = Math.floor(diffSec / 60);
        if (diffMin < 60) {
            return `${diffMin}m ago`;
        }

        const diffHour = Math.floor(diffMin / 60);
        if (diffHour < 24) {
            return `${diffHour}h ago`;
        }

        const diffDay = Math.floor(diffHour / 24);
        return `${diffDay}d ago`;
    }
}
