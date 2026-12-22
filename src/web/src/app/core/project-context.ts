import { Injectable, signal } from '@angular/core';

/** The project the open screen belongs to, so the bar above it can name it. */
@Injectable({ providedIn: 'root' })
export class ProjectContext {
  readonly name = signal<string | null>(null);
  /** Goes up when work on a screen may have changed what is open at the project's steps. */
  readonly changes = signal(0);

  changed(): void {
    this.changes.update((n) => n + 1);
  }
}
