import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { LoadingComponent } from '../../../../shared/components/loading/loading.component';
import { MaterialUiModule } from '../../../../shared/material-ui.module';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PullRequestDataService } from '../../../pull-requests/services/pull-request-data.service';
import { PullRequestItem } from '../../../pull-requests/models/pull-request.model';

type AnalyticsTab = 'PR Reviews' | 'Bugs Caught' | 'Usage';
type Metric = 'reviews' | 'findings' | 'duration';

@Component({
  selector: 'app-overview-page',
  standalone: true,
  imports: [IconComponent, LoadingComponent, MaterialUiModule, RouterLink],
  templateUrl: './overview-page.component.html',
  styleUrl: './overview-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OverviewPageComponent {
  private readonly data = inject(PullRequestDataService);
  readonly loading = this.data.loading;
  readonly error = this.data.error;
  readonly tab = signal<AnalyticsTab>('PR Reviews');
  readonly period = signal(30);
  readonly now = signal(Date.now());
  readonly start = computed(() => {
    const date = new Date(this.now());
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - this.period() + 1);
    return date.getTime();
  });
  readonly rows = computed(() => this.data.pullRequests().filter(pr => {
    const time = new Date(pr.updatedAt).getTime();
    return time >= this.start() && time <= this.now();
  }));
  readonly reviewed = computed(() => this.rows().filter(pr => !!pr.latestReviewId));
  readonly findings = computed(() => this.reviewed().reduce((sum, pr) => sum + pr.resultFailed + pr.resultWarnings, 0));
  readonly duration = computed(() => {
    const runs = this.reviewed().filter(pr => pr.latestReviewStatus === 'COMPLETED' && pr.latestDurationSec > 0);
    return runs.length ? runs.reduce((sum, pr) => sum + pr.latestDurationSec, 0) / runs.length : null;
  });
  readonly warnings = computed(() => this.reviewed().reduce((sum, pr) => sum + pr.resultWarnings, 0));
  readonly findingPrCount = computed(() => this.reviewed().filter(pr => pr.resultFailed + pr.resultWarnings > 0).length);
  readonly repoCount = computed(() => new Set(this.rows().map(pr => pr.repository)).size);
  readonly repositories = computed(() => {
    const counts = new Map<string, number>();
    for (const pr of this.reviewed()) counts.set(pr.repository, (counts.get(pr.repository) ?? 0) + 1);
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 5);
  });
  readonly alerts = computed(() => this.reviewed()
    .filter(pr => pr.resultFailed + pr.resultWarnings > 0)
    .slice().sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 5));

  readonly charts = computed(() => {
    const days = this.period();
    const buckets = Array.from({ length: days }, (_, i) => {
      const date = new Date(this.start());
      date.setDate(date.getDate() + i);
      const end = new Date(date);
      end.setDate(end.getDate() + 1);
      return { date: date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        start: date.getTime(), end: end.getTime(), reviews: 0, findings: 0, duration: 0, samples: 0 };
    });
    for (const pr of this.reviewed()) {
      const time = Date.parse(pr.updatedAt);
      const bucket = buckets.find(b => time >= b.start && time < b.end);
      if (!bucket) continue;
      bucket.reviews++;
      bucket.findings += pr.resultFailed + pr.resultWarnings;
      if (pr.latestReviewStatus === 'COMPLETED' && pr.latestDurationSec > 0) {
        bucket.duration += pr.latestDurationSec;
        bucket.samples++;
      }
    }
    return (['reviews', 'findings', 'duration'] as Metric[]).map(metric => {
      const values = buckets.map(b => metric === 'duration' ? (b.samples ? b.duration / b.samples : 0) : b[metric]);
      const max = Math.max(...values, 1);
      return { metric, hasData: values.some(value => value > 0), values: values.map((value, i) => ({
        value, height: value / max * 100, date: buckets[i].date,
      })) };
    });
  });

  constructor() { void this.data.loadFromBackend(); }
  changePeriod(value: string): void { this.period.set(Number(value)); this.now.set(Date.now()); }
  retry(): void { this.now.set(Date.now()); void this.data.loadFromBackend(); }
  formatDuration(seconds: number | null): string {
    if (seconds === null) return '—';
    const rounded = Math.round(seconds);
    return rounded >= 60 ? Math.floor(rounded / 60) + 'm ' + rounded % 60 + 's' : rounded + 's';
  }
  formatDate(value: string): string { return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); }
  exportCsv(): void {
    const escape = (value: unknown) => {
      let text = String(value ?? '');
      if (/^[=+@\-\t\r]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const header = ['Repository', 'PR', 'Title', 'Updated', 'Review status', 'Failed', 'Warnings', 'Duration seconds'];
    const rows = this.rows().map((pr: PullRequestItem) => [pr.repository, pr.number, pr.title, pr.updatedAt,
      pr.latestReviewStatus, pr.resultFailed, pr.resultWarnings, pr.latestDurationSec]);
    const csv = [header, ...rows].map(row => row.map(escape).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'review-analytics-' + this.period() + 'd.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
