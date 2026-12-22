import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiProblem, toApiProblem } from '../../core/api-problem';
import { AuthService } from '../../core/auth/auth.service';
import { Icon } from '../../shared/icon';
import { bounds } from './geo';
import { Project, ProjectsApi } from './projects.api';

@Component({
  selector: 'app-project-list',
  imports: [RouterLink, DatePipe, Icon],
  template: `
    <div class="page-head">
      <h2>Projects</h2>
      @if (auth.isEngineer()) {
        <a class="button primary" routerLink="/projects/new"><app-icon name="plus" [size]="20" /> New project</a>
      }
    </div>

    @if (problem(); as p) {
      <p class="error" role="alert">{{ p.message }}</p>
    } @else if (projects(); as list) {
      @if (list.length === 0) {
        <p>No projects yet.@if (auth.isEngineer()) { Start one by naming it and drawing its area on the map. }</p>
      } @else {
        <ul class="projects">
          @for (p of list; track p.id) {
            <li>
              <a class="project" [routerLink]="['/projects', p.id]">
                <svg viewBox="0 0 120 84" aria-hidden="true"><path [attr.d]="outline(p)" /></svg>
                <span class="name">{{ p.name }}</span>
                <span class="muted small">Updated {{ p.updatedAt | date: 'd MMM y, HH:mm' }}</span>
                <span class="muted small">Rules {{ p.rulesRef }}</span>
              </a>
            </li>
          }
        </ul>
      }
    } @else {
      <p class="muted">Loading…</p>
    }
  `,
  styles: `
    .projects { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr)); gap: 1rem; }
    .project { display: flex; flex-direction: column; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); color: var(--text); text-decoration: none; overflow: hidden; padding-bottom: .9rem; height: 100%; }
    .project:hover { text-decoration: none; border-color: var(--accent); }
    .project:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    .project > span { padding: 0 1rem; }
    /* The project's own outline on squared paper. */
    svg { display: block; width: 100%; aspect-ratio: 120 / 70; margin-bottom: .75rem; border-bottom: 1px solid var(--border);
      background: repeating-linear-gradient(var(--grid) 0 1px, transparent 1px 20px), repeating-linear-gradient(90deg, var(--grid) 0 1px, transparent 1px 20px), var(--surface-2); }
    path { fill: color-mix(in srgb, var(--accent) 14%, transparent); stroke: var(--accent); stroke-width: 1.4; stroke-linejoin: round; }
    .name { font-size: 1.15rem; font-weight: 600; margin-bottom: .2rem; }
  `,
})
export class ProjectList {
  protected readonly auth = inject(AuthService);
  protected readonly projects = signal<Project[] | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);

  constructor() {
    inject(ProjectsApi).list().subscribe({
      next: (p) => this.projects.set(p),
      error: (e: unknown) => this.problem.set(toApiProblem(e)),
    });
  }

  /** The project area as a path that fills the card's drawing, north up. */
  protected outline(p: Project): string {
    const ring = p.area?.coordinates[0] ?? [];
    if (ring.length < 3) return '';
    const [[west, south], [east, north]] = bounds(p.area);
    const squash = Math.cos((((south + north) / 2) * Math.PI) / 180); // a degree of longitude is shorter than one of latitude
    const scale = Math.min(96 / ((east - west) * squash || 1), 62 / (north - south || 1));
    const x = (lon: number) => 60 + (lon - (west + east) / 2) * squash * scale;
    const y = (lat: number) => 42 - (lat - (south + north) / 2) * scale;
    return `M${ring.map(([lon, lat]) => `${x(lon).toFixed(1)} ${y(lat).toFixed(1)}`).join('L')}Z`;
  }
}
