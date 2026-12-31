import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { MaterialUiModule } from '../../../../shared/material-ui.module';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { FileNavigatorComponent } from '../../../../shared/components/file-navigator/file-navigator.component';
import { LoadingComponent } from '../../../../shared/components/loading/loading.component';
import { PullRequestChangeComment, PullRequestChangeDetail, ReviewFinding } from '../../models/code-review.model';
import { PullRequestDataService } from '../../../pull-requests/services/pull-request-data.service';
import { CodeReviewDataService } from '../../services/code-review-data.service';

type DiffRowKind = 'hunk' | 'context' | 'added' | 'removed';

interface DiffRow {
    key: string;
    kind: DiffRowKind;
    oldLine: number | null;
    newLine: number | null;
    marker: string;
    content: string;
    comments: PullRequestChangeComment[];
    aiFindings: NonNullable<PullRequestChangeDetail['files'][number]['aiFindings']>;
}

@Component({
    selector: 'app-code-reviews-page',
    standalone: true,
    imports: [IconComponent, MaterialUiModule, FormsModule, LoadingComponent, RouterLink, FileNavigatorComponent],
    templateUrl: './code-reviews-page.component.html',
    styleUrl: './code-reviews-page.component.css',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CodeReviewsPageComponent implements OnInit {
    private readonly codeReviewDataService = inject(CodeReviewDataService);
    private readonly route = inject(ActivatedRoute);
    readonly pullRequests = inject(PullRequestDataService);
    readonly workspaceTab = signal<'OVERVIEW' | 'PR' | 'TOUR' | 'CODE'>('OVERVIEW');
    readonly tabs = [
        { id: 'OVERVIEW', label: 'Overview' }, { id: 'PR', label: 'Pull request' },
        { id: 'TOUR', label: 'Tour' }, { id: 'CODE', label: 'Code' },
    ] as const;
    readonly activePr = computed(() => this.pullRequests.pullRequests().find(pr => pr.id === this.targetPullRequestId()));
    readonly prSearch = signal('');
    readonly visiblePrs = computed(() => {
        const query = this.prSearch().trim().toLowerCase();
        return this.pullRequests.pullRequests().filter(pr =>
            !query || `${pr.number} ${pr.title} ${pr.repository} ${pr.author}`.toLowerCase().includes(query));
    });
    readonly changeStats = computed(() => (this.selectedChangeDetail()?.files ?? []).reduce((stats, file) => {
        for (const line of (file.patch ?? '').split('\n')) {
            if (line.startsWith('+') && !line.startsWith('+++')) stats.additions++;
            if (line.startsWith('-') && !line.startsWith('---')) stats.deletions++;
        }
        return stats;
    }, { additions: 0, deletions: 0 }));
    readonly allFindings = computed(() => (this.selectedChangeDetail()?.files ?? []).flatMap(file =>
        file.aiFindings.map(finding => ({ ...finding, filePath: file.filePath }))));
    readonly allComments = computed(() => (this.selectedChangeDetail()?.files ?? []).flatMap(file => file.comments));
    private requestVersion = 0;

    readonly query = signal<string>('');
    readonly severityFilter = signal<'ALL' | ReviewFinding['severity']>('ALL');
    readonly statusFilter = signal<'ALL' | ReviewFinding['status']>('OPEN');
    readonly repositoryFilter = signal<string>('ALL');
    readonly loading = signal<boolean>(false);
    readonly detailLoading = signal<boolean>(false);
    readonly error = signal<string | null>(null);

    readonly refreshingChanges = signal<boolean>(false);
    readonly reviewMode = signal<'TOUR' | 'DIFF'>('TOUR');
    readonly prChatOpen = signal<boolean>(false);

    readonly findings = signal<ReviewFinding[]>([]);
    readonly selectedFindingId = signal<string | null>(null);
    readonly selectedFinding = computed(() =>
        this.findings().find((finding) => finding.id === this.selectedFindingId()) ?? null,
    );
    readonly selectedChangeDetail = signal<PullRequestChangeDetail | null>(null);
    readonly selectedDiffRows = signal<DiffRow[]>([]);
    readonly targetPullRequestId = signal<string | null>(null);
    readonly selectedFilePath = signal<string | null>(null);
    readonly selectedFile = computed(() =>
        this.selectedChangeDetail()?.files.find((file) => file.filePath === this.selectedFilePath()) ?? null,
    );
    readonly fileGroups = computed(() => {
        const files = this.selectedChangeDetail()?.files ?? [];
        const groups = new Map<string, typeof files>();
        for (const file of files) {
            const parts = file.filePath.split('/');
            const folder = parts.length > 1 ? parts.slice(0, -1).join('/') : 'Root';
            const groupFiles = groups.get(folder) ?? [];
            groupFiles.push(file);
            groups.set(folder, groupFiles);
        }
        return Array.from(groups, ([folder, groupedFiles]) => ({ folder, files: groupedFiles }));
    });
    readonly filePaths = computed(() => this.fileGroups().flatMap(group => group.files.map(file => file.filePath)));
    readonly fileIndex = computed(() => this.filePaths().indexOf(this.selectedFilePath() ?? ''));
    moveFile(offset: number): void {
        const path = this.filePaths()[this.fileIndex() + offset];
        if (path) this.selectFile(path);
    }
    readonly reviewSummary = computed(() => {
        const files = this.selectedChangeDetail()?.files ?? [];
        return {
            files: files.length,
            aiFindings: files.reduce((total, file) => total + file.aiFindings.length, 0),
            prComments: files.reduce((total, file) => total + file.comments.length, 0),
        };
    });
    readonly selectedFileChangeStats = computed(() => {
        const patch = this.selectedFile()?.patch ?? '';
        const lines = patch.split('\n');
        return {
            additions: lines.filter((line) => line.startsWith('+') && !line.startsWith('+++')).length,
            deletions: lines.filter((line) => line.startsWith('-') && !line.startsWith('---')).length,
        };
    });

    readonly repositories = computed(() =>
        [...new Set(this.filteredFindings().map((finding: ReviewFinding) => finding.repository))].sort(),
    );

    readonly filteredFindings = computed(() => {
        const query = this.query().trim().toLowerCase();
        const severityFilter = this.severityFilter();
        const statusFilter = this.statusFilter();
        const repositoryFilter = this.repositoryFilter();
        const targetPullRequestId = this.targetPullRequestId();

        return this.findings().filter((finding: ReviewFinding) => {
            const matchesTargetPullRequest =
                targetPullRequestId === null || finding.pullRequestId === targetPullRequestId;
            const matchesQuery =
                query.length === 0 ||
                finding.title.toLowerCase().includes(query) ||
                finding.filePath.toLowerCase().includes(query) ||
                finding.repository.toLowerCase().includes(query) ||
                `#${finding.pullRequestNumber}`.includes(query);

            const matchesSeverity = severityFilter === 'ALL' || finding.severity === severityFilter;
            const matchesStatus = statusFilter === 'ALL' || finding.status === statusFilter;
            const matchesRepository = repositoryFilter === 'ALL' || finding.repository === repositoryFilter;

            return matchesTargetPullRequest && matchesQuery && matchesSeverity && matchesStatus && matchesRepository;
        });
    });

    readonly summary = computed(() => {
        const findings = this.filteredFindings().filter((finding) => finding.source === 'AI');
        return {
            critical: findings.filter((finding) => finding.severity === 'CRITICAL' && finding.status === 'OPEN').length,
            warning: findings.filter((finding) => finding.severity === 'WARNING' && finding.status === 'OPEN').length,
            suggestion: findings.filter((finding) => finding.severity === 'SUGGESTION' && finding.status === 'OPEN').length,
            open: findings.filter((finding) => finding.status === 'OPEN').length,
        };
    });

    ngOnInit(): void {
        void this.pullRequests.loadFromBackend();
        this.route.queryParamMap.subscribe(params => {
            const id = params.get('pullRequestId');
            if (id === this.targetPullRequestId() && this.selectedChangeDetail()) return;
            this.targetPullRequestId.set(id);
            this.workspaceTab.set('OVERVIEW');
            this.reviewMode.set('TOUR');
            this.selectedChangeDetail.set(null);
            this.selectedFilePath.set(null);
            this.selectedDiffRows.set([]);
            this.error.set(null);
            if (id) void this.loadWorkspace(id);
        });
    }

    private async loadWorkspace(id: string): Promise<void> {
        const version = ++this.requestVersion;
        this.loading.set(true);
        try {
            const detail = await this.codeReviewDataService.loadPullRequestChanges(id);
            if (version !== this.requestVersion) return;
            this.selectedChangeDetail.set(detail);
            if (detail.files.length) this.selectFile(detail.files[0].filePath);
        } catch {
            if (version === this.requestVersion) this.error.set('Không tải được danh sách file changes của PR.');
        } finally {
            if (version === this.requestVersion) this.loading.set(false);
        }
    }

    openWorkspaceFile(path: string): void {
        this.selectFile(path);
        this.reviewMode.set('DIFF');
        this.workspaceTab.set('CODE');
    }

    selectFile(filePath: string): void {
        this.selectedFilePath.set(filePath);
        const file = this.selectedChangeDetail()?.files.find((item) => item.filePath === filePath);
        this.selectedDiffRows.set(file?.patch
            ? this.buildDiffRows(file.patch, file.comments, file.aiFindings)
            : []);
    }

    async refreshChanges(): Promise<void> {
        if (this.refreshingChanges()) return;
        this.refreshingChanges.set(true);
        try {
            const pullRequestId = this.targetPullRequestId();
            if (!pullRequestId) return;
            const detail = await this.codeReviewDataService.loadPullRequestChanges(pullRequestId);
            this.selectedChangeDetail.set(detail);
            const selectedPath = this.selectedFilePath();
            const nextPath = detail.files.some((file) => file.filePath === selectedPath)
                ? selectedPath
                : detail.files[0]?.filePath ?? null;
            if (nextPath) this.selectFile(nextPath);
        } catch {
            this.error.set('Không tải lại được dữ liệu review của PR.');
        } finally {
            this.refreshingChanges.set(false);
        }
    }

    async openFindingDetail(finding: ReviewFinding): Promise<void> {
        this.selectedFindingId.set(finding.id);
        this.detailLoading.set(true);

        try {
            const detail = await this.codeReviewDataService.loadPullRequestChanges(finding.pullRequestId, finding.filePath);
            this.selectedChangeDetail.set(detail);

            const file = detail.files[0];
            if (!file || !file.patch) {
                this.selectedDiffRows.set([]);
                return;
            }

            this.selectedDiffRows.set(this.buildDiffRows(file.patch, file.comments, file.aiFindings));
        } catch {
            this.selectedDiffRows.set([]);
        } finally {
            this.detailLoading.set(false);
        }
    }

    clearFilters(): void {
        this.query.set('');
        this.severityFilter.set('ALL');
        this.statusFilter.set('OPEN');
        this.repositoryFilter.set('ALL');
    }

    protected formatCommentDate(value: string): string {
        if (!value) {
            return '';
        }

        const parsed = new Date(value);
        if (Number.isNaN(parsed.getTime())) {
            return '';
        }

        return parsed.toLocaleString();
    }

    private async reloadFindings(): Promise<void> {
        this.loading.set(true);
        this.error.set(null);
        try {
            const findings = await this.codeReviewDataService.loadFindings();
            this.findings.set(findings);

            if (this.targetPullRequestId()) return;

            const visibleFindings = this.filteredFindings();
            const currentSelectionIsVisible = visibleFindings.some(
                (finding) => finding.id === this.selectedFindingId(),
            );
            if (!currentSelectionIsVisible) {
                this.selectedFindingId.set(null);
                this.selectedChangeDetail.set(null);
                this.selectedDiffRows.set([]);
            }

            if (visibleFindings.length > 0 && !currentSelectionIsVisible) {
                const preferredFinding = visibleFindings[0];
                await this.openFindingDetail(preferredFinding);
            }
        } catch {
            this.error.set('Failed to load real code review findings from backend.');
            this.findings.set([]);
            this.selectedChangeDetail.set(null);
            this.selectedDiffRows.set([]);
        } finally {
            this.loading.set(false);
        }
    }

    private buildDiffRows(
        patch: string,
        comments: PullRequestChangeComment[],
        aiFindings: PullRequestChangeDetail['files'][number]['aiFindings'],
    ): DiffRow[] {
        const rows: DiffRow[] = [];
        const commentsByLine = new Map<number, PullRequestChangeComment[]>();
        const aiFindingsByLine = new Map<number, typeof aiFindings>();

        for (const finding of aiFindings) {
            const existing = aiFindingsByLine.get(finding.line) ?? [];
            existing.push(finding);
            aiFindingsByLine.set(finding.line, existing);
        }

        for (const comment of comments) {
            if (comment.line === null) {
                continue;
            }

            const existing = commentsByLine.get(comment.line) ?? [];
            existing.push(comment);
            commentsByLine.set(comment.line, existing);
        }

        let oldLine = 0;
        let newLine = 0;

        for (const line of patch.split('\n')) {
            if (line.startsWith('@@')) {
                const match = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
                if (match) {
                    oldLine = Number(match[1]);
                    newLine = Number(match[2]);
                }

                rows.push({
                    key: `hunk-${rows.length}`,
                    kind: 'hunk',
                    oldLine: null,
                    newLine: null,
                    marker: '@@',
                    content: line,
                    comments: [],
                    aiFindings: [],
                });
                continue;
            }

            if (line.startsWith('\\')) {
                continue;
            }

            const marker = line.charAt(0);
            const content = line.slice(1);

            if (marker === '+') {
                const currentNewLine = newLine;
                rows.push({
                    key: `add-${rows.length}`,
                    kind: 'added',
                    oldLine: null,
                    newLine: currentNewLine,
                    marker,
                    content,
                    comments: [...(commentsByLine.get(currentNewLine) ?? [])],
                    aiFindings: [...(aiFindingsByLine.get(currentNewLine) ?? [])],
                });
                newLine += 1;
                continue;
            }

            if (marker === '-') {
                const currentOldLine = oldLine;
                rows.push({
                    key: `del-${rows.length}`,
                    kind: 'removed',
                    oldLine: currentOldLine,
                    newLine: null,
                    marker,
                    content,
                    comments: [...(commentsByLine.get(currentOldLine) ?? [])],
                    aiFindings: [],
                });
                oldLine += 1;
                continue;
            }

            const currentOldLine = oldLine;
            const currentNewLine = newLine;
            const mergedComments = this.mergeCommentsForLines(
                commentsByLine.get(currentOldLine) ?? [],
                commentsByLine.get(currentNewLine) ?? [],
            );

            rows.push({
                key: `ctx-${rows.length}`,
                kind: 'context',
                oldLine: currentOldLine,
                newLine: currentNewLine,
                marker: marker === ' ' ? ' ' : marker,
                content,
                comments: mergedComments,
                aiFindings: [...(aiFindingsByLine.get(currentNewLine) ?? [])],
            });

            oldLine += 1;
            newLine += 1;
        }

        return rows;
    }

    private mergeCommentsForLines(
        first: PullRequestChangeComment[],
        second: PullRequestChangeComment[],
    ): PullRequestChangeComment[] {
        const merged = [...first];
        const existingIds = new Set(merged.map((comment) => comment.id));

        for (const comment of second) {
            if (!existingIds.has(comment.id)) {
                merged.push(comment);
            }
        }

        return merged;
    }
}
