import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { AiChatDockComponent } from './shared/components/ai-chat-dock/ai-chat-dock.component';
import { AiChatDockService } from './core/services/ai-chat-dock.service';

interface MenuItem {
    label: string;
    route: string;
    icon: string;
    description?: string;
}

@Component({
    selector: 'app-root',
    standalone: true,
    imports: [RouterOutlet, RouterLink, RouterLinkActive, AiChatDockComponent],
    templateUrl: './app.component.html',
    styleUrl: './app.component.css',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {
    constructor(readonly chatDockService: AiChatDockService) { }

    readonly sidebarCollapsed = signal<boolean>(false);
    readonly sidebarDrawerOpen = signal<boolean>(false);
    readonly chatDrawerOpen = signal<boolean>(false);
    readonly searchOpen = signal<boolean>(false);
    readonly menuSearch = signal<string>('');

    // The primary navigation follows Greptile's seven-item workspace structure.
    readonly primaryMenuItems: MenuItem[] = [
        { label: 'Code Review', route: '/pull-requests', icon: '⑂', description: 'Pull request inbox and AI reviews' },
        { label: 'Security', route: '/evaluations', icon: '♢', description: 'Security detection suites and quality checks' },
        { label: 'TREX Flows', route: '/review-pipeline', icon: '⇢', description: 'Review pipeline and execution flow' },
        { label: 'Memory', route: '/knowledge-memory', icon: '⌘', description: 'Review context, rules and reusable knowledge' },
        { label: 'Knowledge Base', route: '/dependency-graph', icon: '▱', description: 'Repository graph and codebase context' },
        { label: 'Analytics', route: '/dashboard', icon: '↗', description: 'Workspace activity and review metrics' },
    ];

    readonly settingsMenuItem: MenuItem = {
        label: 'Settings', route: '/settings', icon: '⚙', description: 'Workspace and review configuration',
    };

    readonly utilityMenuItems: MenuItem[] = [
        { label: 'Repositories', route: '/repositories', icon: '◫', description: 'Connected repositories' },
        { label: 'Review History', route: '/review-history', icon: '◷', description: 'Past review runs' },
        { label: 'Review Details', route: '/code-reviews', icon: '≡', description: 'Changed files and findings' },
        { label: 'Tools & Rules', route: '/tools-rules', icon: '⚑', description: 'Review tools and rules' },
        { label: 'Traces & Logs', route: '/traces-logs', icon: '⋯', description: 'Execution observability' },
        { label: 'Usage & Cost', route: '/usage-cost', icon: '$', description: 'Model usage and costs' },
        { label: 'Model Arena', route: '/model-arena', icon: '◈', description: 'Compare model behavior' },
        { label: 'Models', route: '/models', icon: '◧', description: 'Providers and model defaults' },
        { label: 'Connections', route: '/connections', icon: '⧉', description: 'GitHub and service connections' },
    ];

    readonly searchableMenuItems = computed<MenuItem[]>(() => {
        const query = this.menuSearch().trim().toLowerCase();
        const items = [...this.primaryMenuItems, this.settingsMenuItem, ...this.utilityMenuItems];
        return query
            ? items.filter((item) => `${item.label} ${item.description ?? ''}`.toLowerCase().includes(query))
            : items;
    });

    toggleSidebar(): void {
        this.sidebarCollapsed.update((value: boolean) => !value);
    }

    showSidebarText(): boolean {
        return !this.sidebarCollapsed() || this.sidebarDrawerOpen();
    }

    toggleSidebarDrawer(): void {
        this.sidebarDrawerOpen.update((value: boolean) => !value);
    }

    toggleSearch(): void {
        this.searchOpen.update((value) => !value);
        this.menuSearch.set('');
    }

    closeSearch(): void {
        this.searchOpen.set(false);
        this.menuSearch.set('');
    }

    toggleChatDrawer(): void {
        if (this.chatDockService.isCollapsed()) {
            this.chatDockService.isCollapsed.set(false);
        }
        this.chatDrawerOpen.update((value: boolean) => !value);
    }

    openChatDock(): void {
        this.chatDockService.isCollapsed.set(false);
        this.chatDrawerOpen.set(false);
    }

    closeDrawers(): void {
        this.sidebarDrawerOpen.set(false);
        this.chatDrawerOpen.set(false);
    }
}
