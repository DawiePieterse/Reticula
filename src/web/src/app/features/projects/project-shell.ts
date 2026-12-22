import { Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Observable, catchError, filter, firstValueFrom, of } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { ConnectivityService } from '../../core/connectivity.service';
import { ProjectContext } from '../../core/project-context';
import { Icon, IconName } from '../../shared/icon';
import { DesignApi, DesignRun } from '../design/design.api';
import { FieldApi, FieldProgress } from '../field/field.api';
import { FieldSync } from '../field/sync/field-sync.service';
import { LayoutApi, LayoutSummary } from './layout.api';
import { ProjectsApi } from './projects.api';

export type StepTone = 'done' | 'todo' | 'bad';
export interface StepState {
  tone: StepTone;
  /** Short enough for a badge; done steps show a tick instead. */
  text: string;
  title: string;
}
interface Step {
  path: string[];
  label: string;
  icon: IconName;
  state: StepState | null;
  exact: boolean;
  /** Only the field screen works without the server. */
  offline: boolean;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function layoutState(s: LayoutSummary | null): StepState | null {
  if (!s) return null;
  if (!s.buildings) return { tone: 'todo', text: '!', title: s.stands ? 'No buildings imported yet' : 'No layout imported yet' };
  return { tone: 'done', text: '', title: `${plural(s.stands, 'stand')}, ${plural(s.buildings, 'building')}` };
}

export function fieldState(p: FieldProgress | null): StepState | null {
  if (!p?.buildings) return null;
  if (p.outstanding) return { tone: 'todo', text: String(p.outstanding), title: `${plural(p.outstanding, 'building')} still to inspect` };
  return { tone: 'done', text: '', title: 'Every building is inspected' };
}

export function loadsState(p: FieldProgress | null): StepState | null {
  if (!p?.buildings) return null;
  if (p.buildingsWithoutLoad) return { tone: 'todo', text: String(p.buildingsWithoutLoad), title: `${plural(p.buildingsWithoutLoad, 'building')} without a load` };
  return { tone: 'done', text: '', title: 'Every building has a load' };
}

export function designState(runs: DesignRun[] | null): StepState | null {
  const r = runs?.find((x) => x.current);
  if (!r) return null;
  if (r.stale) return { tone: 'todo', text: '!', title: `Out of date: ${r.stale}` };
  if (r.fitToSubmit) return { tone: 'done', text: '', title: `Run ${r.number} is fit to submit` };
  if (r.failures) return { tone: 'bad', text: String(r.failures), title: `Run ${r.number}: ${plural(r.failures, 'check')} failed` };
  return { tone: 'todo', text: '!', title: `Run ${r.number} is not fit to submit yet` };
}

/** Every project screen sits in this frame: the steps of the job in order, with what is still open at each one. */
@Component({
  selector: 'app-project-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon],
  template: `
    <nav class="rail" aria-label="Project steps">
      @for (s of steps(); track s.label) {
        @if (s.offline || connectivity.online()) {
          <a [routerLink]="s.path" routerLinkActive="active" ariaCurrentWhenActive="step" [routerLinkActiveOptions]="{ exact: s.exact }" [title]="s.state?.title ?? ''">
            <span class="ico">
              <app-icon [name]="s.icon" [size]="24" />
              @if (s.state; as st) {
                <span class="state" [class]="st.tone">
                  @if (st.tone === 'done') { <app-icon name="check" [size]="11" /> } @else { {{ st.text }} }
                </span>
              }
            </span>
            <span>{{ s.label }}</span>
          </a>
        } @else {
          <span class="off" aria-disabled="true" title="Needs a connection"><span class="ico"><app-icon [name]="s.icon" [size]="24" /></span><span>{{ s.label }}</span></span>
        }
      }
    </nav>
    <div class="content"><router-outlet /></div>
  `,
  styles: `
    :host { display: grid; grid-template-columns: 88px minmax(0, 1fr); height: calc(100dvh - var(--bar)); }
    .content { min-width: 0; min-height: 0; overflow-y: auto; }
    .rail { display: flex; flex-direction: column; background: var(--ink); overflow-y: auto; scrollbar-width: none; }
    .rail a, .rail .off {
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .3rem; flex: 0 1 76px; min-height: 58px; padding: .35rem .2rem;
      color: var(--ink-muted); text-decoration: none; font-size: .84rem; font-weight: 500; line-height: 1.1; text-align: center;
    }
    .rail a:hover { color: var(--ink-text); }
    .rail a.active { background: var(--ink-2); color: var(--ink-text); box-shadow: inset 3px 0 0 #62a5f2; }
    .rail a:focus-visible { outline: 3px solid #62a5f2; outline-offset: -3px; }
    .rail .off { opacity: .4; }
    .ico { position: relative; }
    .state {
      position: absolute; left: 17px; top: -7px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px; border: 0;
      display: inline-flex; align-items: center; justify-content: center; font-size: 11.5px; font-weight: 650; line-height: 1; white-space: nowrap;
      background: #f2b33d; color: #14212b;
    }
    .state.done { background: #35c76a; padding: 0; }
    .state.bad { background: #ff6f64; }
    @media (max-width: 900px) {
      :host { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
      .rail { grid-row: 2; flex-direction: row; overflow-x: auto; padding-bottom: env(safe-area-inset-bottom); }
      .rail a, .rail .off { flex: 1 0 74px; min-height: 62px; }
      .rail a.active { box-shadow: inset 0 3px 0 #62a5f2; }
    }
    @media print { :host { display: block; height: auto; } .rail { display: none; } }
  `,
})
export class ProjectShell {
  /** Route parameter. */
  readonly id = input.required<string>();

  protected readonly connectivity = inject(ConnectivityService);
  private readonly auth = inject(AuthService);
  private readonly sync = inject(FieldSync);
  private readonly context = inject(ProjectContext);
  private readonly projects = inject(ProjectsApi);
  private readonly layout = inject(LayoutApi);
  private readonly field = inject(FieldApi);
  private readonly design = inject(DesignApi);

  private readonly name = signal<string | null>(null);
  private readonly summary = signal<LayoutSummary | null>(null);
  private readonly progress = signal<FieldProgress | null>(null);
  private readonly runs = signal<DesignRun[] | null>(null);
  private readonly assistant = signal(false);

  protected readonly steps = computed<Step[]>(() => {
    const base = ['/projects', this.id()];
    const step = (path: string, label: string, icon: IconName, state: StepState | null = null): Step =>
      ({ path: path ? [...base, path] : base, label, icon, state, exact: !path, offline: path === 'field' });
    return [
      step('', 'Layout', 'layout', layoutState(this.summary())),
      step('field', 'Field', 'field', fieldState(this.progress())),
      step('loads', 'Loads', 'loads', loadsState(this.progress())),
      step('network', 'LV network', 'network'),
      step('design', 'Design', 'design', designState(this.runs())),
      step('documents', 'Documents', 'documents'),
      ...(this.auth.isEngineer() ? [step('review', 'Sign-off', 'review')] : []),
      ...(this.assistant() && this.auth.isEngineer() ? [step('assistant', 'Assistant', 'assistant')] : []),
    ];
  });

  constructor() {
    effect(() => {
      const id = this.id();
      const online = this.connectivity.online();
      this.context.changes();
      // Queued field work reaching the server changes the counts too.
      if (this.sync.queued()) return;
      untracked(() => void this.load(id, online));
    });
    // Offline, the name comes from the project data kept on the tablet.
    effect(() => {
      const kept = this.sync.snapshot();
      this.context.name.set(this.name() ?? (kept?.projectId === this.id() ? kept.projectName : null));
    });
    // Work done on one step changes what is open on the others.
    inject(Router).events.pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed()).subscribe(() => void this.load(this.id(), this.connectivity.online()));
    this.design.assistantStatus().subscribe({ next: (s) => this.assistant.set(s.enabled), error: () => undefined });
    inject(DestroyRef).onDestroy(() => this.context.name.set(null));
  }

  /** The steps are a guide: one that cannot be read shows no state rather than an error, and the screen itself says what is wrong. */
  private async load(id: string, online: boolean): Promise<void> {
    if (!online) return;
    const read = <T>(o: Observable<T>) => firstValueFrom(o.pipe(catchError(() => of(null))));
    const [project, summary, progress, runs] = await Promise.all([
      read(this.projects.get(id)), read(this.layout.summary(id)), read(this.field.progress(id)), read(this.design.runs(id)),
    ]);
    if (id !== this.id()) return;
    this.name.set(project?.name ?? null);
    this.summary.set(summary);
    this.progress.set(progress);
    this.runs.set(runs?.runs ?? null);
  }
}
