import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { MaterialUiModule } from '../../../../shared/material-ui.module';
import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';

 type MemoryKind = 'Semantic' | 'Episodic' | 'Procedural' | 'Architecture';
 interface MemoryRecord { id: string; title: string; detail: string; kind: MemoryKind; source: string; confidence: number; updated: string; uses: number; tags: string[]; }

@Component({
  selector: 'app-knowledge-memory-page',
  standalone: true, imports: [IconComponent, MaterialUiModule],
  templateUrl: './knowledge-memory-page.component.html',
  styleUrl: './knowledge-memory-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KnowledgeMemoryPageComponent {
  readonly activeTab = signal<'library' | 'retrieval' | 'consolidation'>('library');
  readonly search = signal('');
  readonly filter = signal<'All' | MemoryKind>('All');
  readonly selected = signal<string>('mem-001');
  readonly showAdd = signal(false);
  readonly savedMessage = signal('');
  readonly draftTitle = signal('');
  readonly draftKind = signal<MemoryKind>('Semantic');
  readonly draftDetail = signal('');
  readonly draftTags = signal('');
  readonly editingMemoryId = signal<string | null>(null);
  readonly archivedMemory = signal<MemoryRecord | null>(null);
  readonly memories = signal<MemoryRecord[]>([
    { id: 'mem-001', title: 'Prefer early returns for guard clauses', detail: 'In Angular and Python code, validate preconditions at the beginning of a function and return early to reduce nested branches.', kind: 'Semantic', source: 'Review #CR-184 · payments-api', confidence: 0.96, updated: '2h ago', uses: 24, tags: ['code-style', 'readability', 'typescript'] },
    { id: 'mem-002', title: 'Repository uses feature-first Angular structure', detail: 'Organize frontend features under src/app/features. Keep page components, services, models and shared UI separated by responsibility.', kind: 'Architecture', source: 'Repository scan · web-client', confidence: 0.99, updated: 'Yesterday', uses: 18, tags: ['angular', 'architecture', 'frontend'] },
    { id: 'mem-003', title: 'Null handling regression in PR #142', detail: 'A missing optional customer profile caused a runtime exception in invoice generation. Add explicit null guards and a regression test for absent profiles.', kind: 'Episodic', source: 'Resolved finding · PR #142', confidence: 0.91, updated: '3 days ago', uses: 7, tags: ['bug-pattern', 'null-safety', 'regression'] },
    { id: 'mem-004', title: 'API clients must not retry non-idempotent writes', detail: 'Retry policy for POST operations must be guarded by idempotency keys or explicit server guarantees. Prefer bounded retries with jitter for safe operations.', kind: 'Semantic', source: 'Team review rule · API reliability', confidence: 0.94, updated: '4 days ago', uses: 12, tags: ['api', 'reliability', 'security'] },
    { id: 'mem-005', title: 'Skill: inspect auth boundary on changed routes', detail: 'When a PR adds or changes an endpoint, identify the auth middleware, verify permission checks and confirm unauthorized paths are covered by tests.', kind: 'Procedural', source: 'Review skill · security-review', confidence: 0.88, updated: 'Last week', uses: 31, tags: ['security', 'workflow', 'skill'] },
    { id: 'mem-006', title: 'Prefer shared DTO validation over controller checks', detail: 'Request validation belongs in reusable DTO/schema validation. Controllers should orchestrate and avoid duplicating field-level validation.', kind: 'Semantic', source: 'Review #CR-176 · backend-api', confidence: 0.87, updated: 'Last week', uses: 9, tags: ['nestjs', 'validation', 'maintainability'] },
  ]);
  readonly filteredMemories = computed(() => this.memories().filter(m => (this.filter() === 'All' || m.kind === this.filter()) && `${m.title} ${m.detail} ${m.tags.join(' ')}`.toLowerCase().includes(this.search().toLowerCase())));
  readonly selectedMemory = computed<MemoryRecord | null>(() => this.filteredMemories().find(m => m.id === this.selected()) ?? this.filteredMemories()[0] ?? null);
  readonly semanticCount = computed(() => this.memories().filter(m => m.kind === 'Semantic').length);
  readonly selectedCount = computed(() => this.memories().length);
  readonly totalUses = computed(() => this.memories().reduce((n, m) => n + m.uses, 0));
  selectMemory(id: string): void { this.selected.set(id); }
  setTab(tab: 'library' | 'retrieval' | 'consolidation'): void { this.activeTab.set(tab); }
  openAdd(): void {
    this.editingMemoryId.set(null);
    this.draftTitle.set('');
    this.draftKind.set('Semantic');
    this.draftDetail.set('');
    this.draftTags.set('');
    this.showAdd.set(true);
  }
  openEdit(): void {
    const memory = this.selectedMemory();
    if (!memory) return;
    this.editingMemoryId.set(memory.id);
    this.draftTitle.set(memory.title);
    this.draftKind.set(memory.kind);
    this.draftDetail.set(memory.detail);
    this.draftTags.set(memory.tags.join(', '));
    this.showAdd.set(true);
  }
  saveMemory(): void {
    const title = this.draftTitle().trim();
    const detail = this.draftDetail().trim();
    if (!title || !detail) return;
    const tags = this.draftTags().split(',').map(tag => tag.trim()).filter(Boolean);
    const editingId = this.editingMemoryId();
    const id = editingId ?? `mem-${Date.now()}`;
    if (editingId) {
      this.memories.update(records => records.map(record => record.id === editingId
        ? { ...record, title, detail, kind: this.draftKind(), tags, updated: 'just now' }
        : record));
    } else {
      this.memories.update(records => [{
        id, title, detail, kind: this.draftKind(), source: 'Manual workspace context',
        confidence: 0.8, updated: 'just now', uses: 0, tags,
      }, ...records]);
    }
    this.selected.set(id);
    this.search.set('');
    this.filter.set('All');
    this.showAdd.set(false);
    this.savedMessage.set(editingId ? 'Memory updated.' : 'Memory saved to this workspace.');
  }
  archiveSelected(): void {
    const memory = this.selectedMemory();
    if (!memory) return;
    this.archivedMemory.set(memory);
    this.memories.update(records => records.filter(record => record.id !== memory.id));
    this.selected.set(this.memories()[0]?.id ?? '');
    this.savedMessage.set('Memory archived.');
  }
  undoArchive(): void {
    const memory = this.archivedMemory();
    if (!memory) return;
    this.memories.update(records => [memory, ...records]);
    this.selected.set(memory.id);
    this.archivedMemory.set(null);
    this.savedMessage.set('Memory restored.');
  }
  dismissMessage(): void { this.savedMessage.set(''); }
  consolidate(): void { this.savedMessage.set('Consolidation preview complete · 3 candidates reviewed · no records changed.'); }
}
