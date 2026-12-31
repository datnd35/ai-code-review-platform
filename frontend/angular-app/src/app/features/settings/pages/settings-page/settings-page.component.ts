import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { MaterialUiModule } from '../../../../shared/material-ui.module';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-settings-page',
  standalone: true,
  imports: [IconComponent, MaterialUiModule, CommonModule, FormsModule, RouterLink],
  templateUrl: './settings-page.component.html',
  styleUrl: './settings-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsPageComponent {
  activeSection = 'General';
  saveError = false;
  get errorMessage(): string { return 'Check the workspace name, branch and review limit, or browser storage.'; }
  private savedSnapshot = '';
  get dirty(): boolean { return JSON.stringify(this.values()) !== this.savedSnapshot; }
  get saved(): boolean { return this.justSaved && !this.dirty; }
  private justSaved = false;
  sections = ['General', 'Review', 'AI Engine', 'Integrations', 'Security', 'Notifications'];
  workspaceName = 'AI Code Review';
  defaultBranch = 'main';
  reviewMode = 'Automatic + manual';
  maxConcurrentReviews = 3;
  includeDraftPrs = false;
  autoReviewOnPr = true;
  requireHumanApproval = true;
  redactSecrets = true;
  retainLogs = '30 days';
  language = 'English';
  timezone = 'Asia/Ho_Chi_Minh';
  reviewCompletedNotifications = true;
  reviewFailedNotifications = true;
  criticalFindingNotifications = true;

  private readonly storageKey = 'ai-code-review.workspace-settings.v1';

  constructor() {
    try {
      const saved = localStorage.getItem(this.storageKey);
      if (saved) Object.assign(this, JSON.parse(saved));
    } catch {
      // Keep the in-memory defaults if browser storage is unavailable or malformed.
    }
    this.savedSnapshot = JSON.stringify(this.values());
  }

  selectSection(section: string): void { this.activeSection = section; this.justSaved = false; this.saveError = false; }
  private values() {
    return {
      workspaceName: this.workspaceName,
      defaultBranch: this.defaultBranch,
      reviewMode: this.reviewMode,
      maxConcurrentReviews: this.maxConcurrentReviews,
      includeDraftPrs: this.includeDraftPrs,
      autoReviewOnPr: this.autoReviewOnPr,
      requireHumanApproval: this.requireHumanApproval,
      redactSecrets: this.redactSecrets,
      retainLogs: this.retainLogs,
      language: this.language,
      timezone: this.timezone,
      reviewCompletedNotifications: this.reviewCompletedNotifications,
      reviewFailedNotifications: this.reviewFailedNotifications,
      criticalFindingNotifications: this.criticalFindingNotifications,
    };
  }
  save(): void {
    if (!this.workspaceName.trim() || !this.defaultBranch.trim() || !Number.isInteger(this.maxConcurrentReviews) || this.maxConcurrentReviews < 1 || this.maxConcurrentReviews > 10) {
      this.saveError = true;
      return;
    }
    const values = this.values();
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(values));
    } catch {
      this.saveError = true;
      return;
    }
    this.savedSnapshot = JSON.stringify(values);
    this.justSaved = true;
    this.saveError = false;
  }
}
