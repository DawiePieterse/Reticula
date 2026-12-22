import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { toApiProblem } from '../../core/api-problem';
import { AuthService } from '../../core/auth/auth.service';
import { AssistantPanel } from './assistant-panel';
import { DesignApi, DesignRun } from './design.api';
import { DocumentsPanel } from './documents-panel';
import { ReviewPanel } from './review-panel';

/** The steps after the design: its documents, review and sign-off, and the assistant when it is turned on. */
@Component({
  selector: 'app-output-page',
  imports: [DocumentsPanel, ReviewPanel, AssistantPanel],
  template: `
    <div class="page">
      @if (problem()) { <p class="error" role="alert">{{ problem() }}</p> }
      @switch (section()) {
        @case ('documents') { <app-documents-panel [projectId]="id()" [canEdit]="canEdit()" [hasDesign]="hasDesign()" /> }
        @case ('review') { <app-review-panel [projectId]="id()" [hasDesign]="hasDesign()" /> }
        @case ('assistant') { <app-assistant-panel [projectId]="id()" (started)="toDesign()" /> }
      }
    </div>
  `,
})
export class OutputPage {
  /** Route parameter. */
  readonly id = input.required<string>();
  /** Route data. */
  readonly section = input.required<'documents' | 'review' | 'assistant'>();

  private readonly api = inject(DesignApi);
  private readonly router = inject(Router);
  protected readonly canEdit = inject(AuthService).isEngineer;
  private readonly runs = signal<DesignRun[]>([]);
  protected readonly problem = signal<string | null>(null);
  protected readonly hasDesign = computed(() => this.runs().some((r) => r.current));

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => void this.load(id));
    });
  }

  /** An accepted proposal starts a run; the design screen picks up its progress. */
  protected toDesign(): void {
    void this.router.navigate(['/projects', this.id(), 'design']);
  }

  private async load(id: string): Promise<void> {
    try {
      this.runs.set((await firstValueFrom(this.api.runs(id))).runs);
    } catch (e) {
      this.problem.set(toApiProblem(e).message);
    }
  }
}
