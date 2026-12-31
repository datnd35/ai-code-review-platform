import { IconComponent } from '../icon/icon.component';
import { MaterialUiModule } from '../../material-ui.module';
import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

@Component({
  selector: 'app-file-navigator',
  standalone: true, imports: [IconComponent, MaterialUiModule],
  templateUrl: './file-navigator.component.html',
  styleUrl: './file-navigator.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FileNavigatorComponent {
  readonly paths = input.required<readonly string[]>();
  readonly selected = input<string | null>(null);
  readonly fileSelected = output<string>();
  readonly collapsed = signal<ReadonlySet<string>>(new Set());
  readonly search = signal('');
  readonly groups = computed(() => {
    const query = this.search().trim().toLowerCase();
    const groups = new Map<string, string[]>();
    for (const path of this.paths()) {
      if (query && !path.toLowerCase().includes(query)) continue;
      const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : 'Root';
      const files = groups.get(folder) ?? [];
      files.push(path);
      groups.set(folder, files);
    }
    return Array.from(groups, ([folder, files]) => ({ folder, files }));
  });

  toggle(folder: string): void {
    const next = new Set(this.collapsed());
    if (next.has(folder)) next.delete(folder);
    else next.add(folder);
    this.collapsed.set(next);
  }

  name(path: string): string {
    return path.split('/').pop() ?? path;
  }
}
