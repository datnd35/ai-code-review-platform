export type ReviewSeverity = 'CRITICAL' | 'HIGH' | 'WARNING' | 'MEDIUM' | 'LOW' | 'INFO' | 'SUGGESTION';
export type ReviewStatus = 'OPEN' | 'RESOLVED';
export type ReviewItemSource = 'AI' | 'PR_COMMENT';

export interface ReviewFinding {
    id: string;
    pullRequestId: string;
    repository: string;
    repositoryFullName: string;
    pullRequestNumber: number;
    pullRequestTitle: string;
    filePath: string;
    line: number | null;
    title: string;
    description: string;
    source: ReviewItemSource;
    author: string | null;
    severity: ReviewSeverity;
    status: ReviewStatus;
    updatedAt: string;
}

export interface PullRequestChangeComment {
    id: string;
    author: string;
    body: string;
    filePath: string;
    line: number | null;
    createdAt: string;
}

export interface PullRequestAiFinding {
    id: string;
    title: string;
    description: string;
    severity: ReviewSeverity;
    line: number;
}

export interface PullRequestFileChange {
    filePath: string;
    patch: string;
    comments: PullRequestChangeComment[];
    aiFindings: PullRequestAiFinding[];
}

export interface PullRequestChangeDetail {
    pullRequestId: string;
    repository: string;
    repositoryFullName: string;
    pullRequestNumber: number;
    pullRequestTitle: string;
    files: PullRequestFileChange[];
}
