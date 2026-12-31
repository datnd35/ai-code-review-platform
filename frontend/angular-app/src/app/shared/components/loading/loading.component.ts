import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

@Component({
    selector: 'app-loading',
    standalone: true,
    imports: [MatProgressSpinnerModule],
    templateUrl: './loading.component.html',
    styleUrl: './loading.component.css',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.loading-region]': 'centered && !iconOnly',
        '[class.loading-fill]': 'fill && centered && !iconOnly',
        '[class.loading-inline]': '!centered || iconOnly',
    },
})
export class LoadingComponent {
    @Input() message: string = 'Loading...';
    @Input() size: 'sm' | 'md' | 'lg' = 'md';
    @Input() centered: boolean = true;
    /** Fill the available content area when its parent provides space. */
    @Input() fill = false;
    /** Hide the visual label when the surrounding control already provides it. */
    @Input() iconOnly = false;
    /** Decorative indicators are excluded from the accessibility tree. */
    @Input() decorative = false;

    get diameter(): number {
        return this.size === 'sm' ? 18 : this.size === 'lg' ? 40 : this.centered ? 36 : 24;
    }
}
