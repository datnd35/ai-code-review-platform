import { MaterialUiModule } from '../../../../shared/material-ui.module';
import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';

type EvalStatus = 'Passed' | 'Failed' | 'Running' | 'Draft';
type SecurityTab = 'checks' | 'radar' | 'rules';
interface EvalRun {
  id: string;
  name: string;
  target: string;
  status: EvalStatus;
  score: number | null;
  tests: number;
  passed: number;
  duration: string;
  date: string;
}

@Component({
  selector: 'app-evaluations-page',
  standalone: true, imports: [MaterialUiModule],
  templateUrl: './evaluations-page.component.html',
  styleUrl: './evaluations-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EvaluationsPageComponent {
  readonly tab = signal<SecurityTab>('checks');
  readonly search = signal('');
  readonly filter = signal('All statuses');
  readonly selected = signal<EvalRun | null>(null);
  readonly showDraft = signal(false);
  readonly draftName = signal('');
  readonly draftTarget = signal('');
  readonly runs = signal<EvalRun[]>([
    { id: 'eval_9c31a2', name: 'PR Review Quality · v1.4', target: 'acme/platform-api · PR #284', status: 'Passed', score: 92, tests: 24, passed: 22, duration: '1m 42s', date: '12 min ago' },
    { id: 'eval_8b20d1', name: 'Security Rules Regression', target: 'acme/platform-api · PR #281', status: 'Failed', score: 68, tests: 18, passed: 12, duration: '58s', date: '34 min ago' },
    { id: 'eval_7a19f0', name: 'Review Accuracy Benchmark', target: 'acme/checkout · PR #96', status: 'Passed', score: 89, tests: 30, passed: 27, duration: '2m 16s', date: '1 hour ago' },
    { id: 'eval_6d12e8', name: 'Prompt Baseline · v2.0', target: 'acme/platform-api · branch main', status: 'Passed', score: 95, tests: 20, passed: 19, duration: '1m 08s', date: 'Yesterday' },
  ]);
  readonly visible = computed(() => {
    const query = this.search().trim().toLowerCase();
    return this.runs().filter(run =>
      (this.tab() !== 'radar' || /security/i.test(run.name) || run.status === 'Draft') &&
      (this.filter() === 'All statuses' || run.status === this.filter()) &&
      `${run.name} ${run.target} ${run.id}`.toLowerCase().includes(query));
  });

  setTab(tab: SecurityTab): void {
    this.tab.set(tab);
    this.selected.set(null);
    this.showDraft.set(false);
    this.search.set('');
    this.filter.set('All statuses');
  }

  openDraft(): void {
    this.draftName.set('');
    this.draftTarget.set('');
    this.showDraft.set(true);
  }

  saveDraft(): void {
    const name = this.draftName().trim();
    const target = this.draftTarget().trim();
    if (!name || !target) return;
    const run: EvalRun = { id: `draft_${Date.now()}`, name, target, status: 'Draft', score: null, tests: 0, passed: 0, duration: '—', date: 'Just now' };
    this.runs.update(runs => [run, ...runs]);
    this.setTab('checks');
    this.selected.set(run);
  }
}
