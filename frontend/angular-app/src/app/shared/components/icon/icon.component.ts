import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

/** Local Lucide SVG icons. Decorative by default, with labels on the parent control. */
@Component({
  selector: 'app-icon',
  standalone: true,
  template: `<svg [attr.width]="size" [attr.height]="size" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true" focusable="false">
    <use [attr.href]="href"></use>
  </svg>`,
  styles: [':host { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; vertical-align: middle; line-height: 0; }'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IconComponent {
  @Input({ required: true }) name = 'circle';
  @Input() size = 18;

  get href(): string {
    return 'assets/icons/lucide.svg#' + encodeURIComponent(this.name);
  }
}
