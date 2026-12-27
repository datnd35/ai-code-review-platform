import { Injectable } from '@angular/core';

import {
    ReviewExecutionDetail,
    ReviewWorkflowDefinition,
} from '../models/review-workflow.models';

@Injectable({ providedIn: 'root' })
export class ReviewExecutionDataService {
    async loadWorkflow(): Promise<ReviewWorkflowDefinition> {
        const response = await fetch(this.apiUrl('/api/v1/review-workflows/default'));
        if (!response.ok) {
            throw new Error(`Could not load workflow definition (${response.status})`);
        }
        return await response.json() as ReviewWorkflowDefinition;
    }

    async loadExecution(
        reviewId: string,
        options: { attempt?: number; eventsCursor?: string; eventsLimit?: number } = {},
    ): Promise<ReviewExecutionDetail> {
        const query = new URLSearchParams();
        if (options.attempt !== undefined) query.set('attempt', String(options.attempt));
        if (options.eventsCursor) query.set('events_cursor', options.eventsCursor);
        query.set('events_limit', String(options.eventsLimit ?? 100));
        const response = await fetch(
            this.apiUrl(`/api/v1/code-reviews/${encodeURIComponent(reviewId)}/execution?${query.toString()}`),
        );
        if (!response.ok) {
            const detail = await response.json().catch(() => null) as { detail?: string } | null;
            const error = new Error(detail?.detail ?? `Could not load review execution (${response.status})`);
            Object.assign(error, { status: response.status });
            throw error;
        }
        return await response.json() as ReviewExecutionDetail;
    }

    private apiUrl(path: string): string {
        if (typeof window !== 'undefined' && window.location.port === '4200') {
            return `${window.location.protocol}//${window.location.hostname}:8000${path}`;
        }
        return path;
    }
}
