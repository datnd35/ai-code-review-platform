import { MaterialUiModule } from '../../../../shared/material-ui.module';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
    selector: 'app-repository-confirm-dialog',
    standalone: true, imports: [MaterialUiModule],
    templateUrl: './repository-confirm-dialog.component.html',
    styleUrl: './repository-confirm-dialog.component.css',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RepositoryConfirmDialogComponent {
    @Input({ required: true }) title!: string;
    @Input({ required: true }) message!: string;

    @Output() readonly cancel = new EventEmitter<void>();
    @Output() readonly confirm = new EventEmitter<void>();
}
