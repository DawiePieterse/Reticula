import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiProblem, toApiProblem } from '../../core/api-problem';
import { AuthService } from '../../core/auth/auth.service';
import { AreaMap } from './area-map';
import { LayoutLayers, ProjectLayout } from './project-layout';
import { GeoJsonPolygon } from './geo';
import { ProjectsApi } from './projects.api';

@Component({
  selector: 'app-project-edit',
  imports: [ReactiveFormsModule, AreaMap, ProjectLayout],
  host: { class: 'workspace' },
  template: `
    <div class="stage">
      <app-area-map
        [area]="area()"
        [editable]="canEdit()"
        (areaChange)="setArea($event)"
        [stands]="layers().stands"
        [buildings]="layers().buildings"
        [preview]="layers().preview"
        [roads]="layers().roads"
        [contours]="layers().contours"
        [network]="layers().network"
        [focusId]="focusId()"
        (featureClick)="focusId.set($event)"
      />
    </div>
    <aside class="panel">
      <h2>{{ isNew() ? 'New project' : 'Layout' }}</h2>
      @if (isNew()) {
        <p class="muted">Name the project, choose the authority whose rules it follows, and draw its area on the map.</p>
      }

      @if (conflict()) {
        <div class="banner warn" role="alert">
          <p>
            This project was changed elsewhere since you opened it. Your changes were not saved and
            are still shown below.
          </p>
          <button type="button" (click)="reloadLatest()">Discard mine and load the latest</button>
        </div>
      }
      @if (problem(); as p) {
        <p class="error" role="alert">{{ p.message }}</p>
      }

      @if (id(); as projectId) {
        <app-project-layout
          [projectId]="projectId"
          [canEdit]="canEdit()"
          (layersChange)="layers.set($event)"
          (focus)="focusId.set($event)"
        />
      }

      <details class="ruled" [open]="detailsOpen()" (toggle)="opened.set($any($event.target).open)">
        <summary>Name, rules and area</summary>
        <form [formGroup]="form" (ngSubmit)="save()">
          <label>
            Name
            <input formControlName="name" autocomplete="off" />
            @for (e of fieldErrors('name'); track e) {
              <span class="field-error">{{ e }}</span>
            }
          </label>

          <label>
            Rules file
            <select formControlName="rulesRef">
              <option value="" disabled>Choose authority rules</option>
              @for (r of rules(); track r) {
                <option [value]="r">{{ r }}</option>
              }
            </select>
            @for (e of fieldErrors('rulesRef'); track e) {
              <span class="field-error">{{ e }}</span>
            }
          </label>

          <p class="muted">
            {{ area() ? (areaChanged() ? 'The area on the map is new. Save to keep it.' : 'The area is the dashed outline on the map.') : 'No area drawn yet. Use Draw area on the map.' }}
          </p>
          @for (e of fieldErrors('area'); track e) {
            <p class="field-error">{{ e }}</p>
          }

          @if (canEdit()) {
            <div class="actions">
              <button type="submit" class="primary" [disabled]="saving() || form.invalid || !area()">
                {{ saving() ? 'Saving…' : isNew() ? 'Create project' : 'Save' }}
              </button>
            </div>
          }
        </form>
      </details>
    </aside>
  `,
})
export class ProjectEdit {
  /** Route parameter; absent for /projects/new. */
  readonly id = input<string>();

  private readonly api = inject(ProjectsApi);
  private readonly router = inject(Router);
  protected readonly canEdit = inject(AuthService).isEngineer;

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    rulesRef: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });
  protected readonly area = signal<GeoJsonPolygon | null>(null);
  protected readonly rules = signal<string[]>([]);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly conflict = signal(false);
  protected readonly saving = signal(false);
  protected readonly isNew = computed(() => !this.id());
  protected readonly layers = signal<LayoutLayers>({
    stands: null,
    buildings: null,
    preview: null,
    roads: null,
    contours: null,
    network: null,
  });
  protected readonly focusId = signal<string | null>(null);
  /** The outline was redrawn and is not saved yet. */
  protected readonly areaChanged = signal(false);
  protected readonly opened = signal(false);
  protected readonly detailsOpen = computed(() => this.opened() || this.isNew() || this.areaChanged() || this.conflict() || !!this.problem());
  private version: number | undefined;

  constructor() {
    if (!this.canEdit()) this.form.disable();
    this.api
      .rules()
      .subscribe({
        next: (r) => this.rules.set(r),
        error: (e: unknown) => this.problem.set(toApiProblem(e)),
      });
    effect(() => {
      const id = this.id();
      if (id) untracked(() => void this.load(id));
    });
  }

  protected setArea(a: GeoJsonPolygon | null): void {
    this.area.set(a);
    this.areaChanged.set(true);
  }

  protected fieldErrors(field: string): string[] {
    return this.problem()?.fieldErrors[field] ?? [];
  }

  protected async save(): Promise<void> {
    if (this.form.invalid || !this.area()) return;
    this.saving.set(true);
    this.problem.set(null);
    this.conflict.set(false);
    const body = { ...this.form.getRawValue(), area: this.area(), version: this.version };
    try {
      const id = this.id();
      const saved = await firstValueFrom(id ? this.api.update(id, body) : this.api.create(body));
      this.version = saved.version;
      this.areaChanged.set(false);
      if (!id) await this.router.navigate(['/projects', saved.id]);
    } catch (e) {
      const p = toApiProblem(e);
      if (p.status === 409) this.conflict.set(true);
      else this.problem.set(p);
    } finally {
      this.saving.set(false);
    }
  }

  protected async reloadLatest(): Promise<void> {
    const id = this.id();
    if (id) await this.load(id);
  }

  private async load(id: string): Promise<void> {
    try {
      const p = await firstValueFrom(this.api.get(id));
      this.form.patchValue({ name: p.name, rulesRef: p.rulesRef });
      this.area.set(p.area);
      this.areaChanged.set(false);
      this.version = p.version;
      this.conflict.set(false);
      this.problem.set(null);
    } catch (e) {
      this.problem.set(toApiProblem(e));
    }
  }
}
