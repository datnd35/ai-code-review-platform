import { Injectable } from '@angular/core';

import {
    PullRequestChangeComment,
    PullRequestChangeDetail,
    PullRequestFileChange,
    ReviewFinding,
} from '../models/code-review.model';

interface ReviewFindingApiItem {
    id: string;
    pull_request_id: string;
    repository: string;
    repository_full_name: string;
    pull_request_number: number;
    pull_request_title: string;
    file_path: string;
    line: number | null;
    title: string;
    description: string;
    source: 'AI' | 'PR_COMMENT';
    author: string | null;
    severity: string;
    status: string;
    updated_at: string;
}

interface ReviewFindingsApiResponse {
    items: ReviewFindingApiItem[];
}

interface PullRequestChangeCommentApiItem {
    id: string;
    author: string;
    body: string;
    file_path: string;
    line: number | null;
    created_at: string;
    commit_sha: string | null;
}

interface PullRequestFileChangeApiItem {
    file_path: string;
    patch: string;
    comments: PullRequestChangeCommentApiItem[];
    ai_findings: { id: string; title: string; description: string; severity: string; line: number; commit_sha: string | null }[];
}

interface PullRequestChangeDetailApiResponse {
    pull_request_id: string;
    repository: string;
    repository_full_name: string;
    pull_request_number: number;
    pull_request_title: string;
    review_commit_sha: string | null;
    files: PullRequestFileChangeApiItem[];
}

@Injectable({
    providedIn: 'root',
})
export class CodeReviewDataService {
    async loadFindings(): Promise<ReviewFinding[]> {
        const backendApiUrl = this.resolveBackendApiUrl('/api/v1/code-reviews/findings');
        const response = await fetch(backendApiUrl);

        if (!response.ok) {
            throw new Error(`Failed to load findings: ${response.status}`);
        }

        const payload = (await response.json()) as ReviewFindingsApiResponse;
        return payload.items.map((item) => this.mapFinding(item));
    }

    async loadPullRequestChanges(pullRequestId: string, filePath?: string): Promise<PullRequestChangeDetail> {
        const query = filePath ? `?file_path=${encodeURIComponent(filePath)}` : '';
        const backendApiUrl = this.resolveBackendApiUrl(
            `/api/v1/code-reviews/pull-requests/${pullRequestId}/changes${query}`,
        );
        const response = await fetch(backendApiUrl);

        if (!response.ok) {
            throw new Error(`Failed to load pull request changes: ${response.status}`);
        }

        return this.mapPullRequestChangeDetail((await response.json()) as PullRequestChangeDetailApiResponse);
    }

    private mapFinding(item: ReviewFindingApiItem): ReviewFinding {
        return {
            id: item.id,
            pullRequestId: item.pull_request_id,
            repository: item.repository,
            repositoryFullName: item.repository_full_name,
            pullRequestNumber: item.pull_request_number,
            pullRequestTitle: item.pull_request_title,
            filePath: item.file_path,
            line: item.line,
            title: item.title,
            description: item.description,
            source: item.source,
            author: item.author,
            severity: this.toSeverity(item.severity),
            status: this.toStatus(item.status),
            updatedAt: item.updated_at,
        };
    }

    private mapPullRequestChangeDetail(item: PullRequestChangeDetailApiResponse): PullRequestChangeDetail {
        return {
            pullRequestId: item.pull_request_id,
            repository: item.repository,
            repositoryFullName: item.repository_full_name,
            pullRequestNumber: item.pull_request_number,
            pullRequestTitle: item.pull_request_title,
            reviewCommitSha: item.review_commit_sha,
            files: item.files.map((file) => this.mapFileChange(file)),
        };
    }

    private mapFileChange(item: PullRequestFileChangeApiItem): PullRequestFileChange {
        return {
            filePath: item.file_path,
            patch: item.patch,
            comments: item.comments.map((comment) => this.mapComment(comment)),
            aiFindings: (item.ai_findings ?? []).map((finding) => ({
                id: finding.id,
                title: finding.title,
                description: finding.description,
                severity: this.toSeverity(finding.severity),
                line: finding.line,
                commitSha: finding.commit_sha,
            })),
        };
    }

    private mapComment(item: PullRequestChangeCommentApiItem): PullRequestChangeComment {
        return {
            id: item.id,
            author: item.author,
            body: item.body,
            filePath: item.file_path,
            line: item.line,
            createdAt: item.created_at,
            commitSha: item.commit_sha,
        };
    }

    private toSeverity(value: string): ReviewFinding['severity'] {
        const normalized = value.toUpperCase();
        if (normalized === 'CRITICAL') {
            return 'CRITICAL';
        }
        if (normalized === 'HIGH') {
            return 'HIGH';
        }
        if (normalized === 'MEDIUM' || normalized === 'WARNING') {
            return 'WARNING';
        }
        if (normalized === 'LOW') {
            return 'LOW';
        }
        if (normalized === 'INFO') {
            return 'INFO';
        }
        return 'SUGGESTION';
    }

    private toStatus(value: string): ReviewFinding['status'] {
        return value.toUpperCase() === 'RESOLVED' ? 'RESOLVED' : 'OPEN';
    }

    private resolveBackendApiUrl(path: string): string {
        const normalizedPath = path.startsWith('/') ? path : `/${path}`;

        if (typeof window !== 'undefined' && window.location.port === '4200') {
            const protocol = window.location.protocol;
            const hostname = window.location.hostname;
            return `${protocol}//${hostname}:8000${normalizedPath}`;
        }

        return normalizedPath;
    }
}
