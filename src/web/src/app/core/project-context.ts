import { Injectable, signal } from '@angular/core';

/** The project the open screen belongs to, so the bar above it can name it. */
@Injectable({ providedIn: 'root' })
export class ProjectContext {
  readonly name = signal<string | null>(null);
}
