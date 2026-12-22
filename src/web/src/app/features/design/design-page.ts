import { DatePipe } from '@angular/common';
import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { toApiProblem } from '../../core/api-problem';
import { AuthService } from '../../core/auth/auth.service';
import { ProjectContext } from '../../core/project-context';
import { Job, JobsService, isFinished } from '../../core/jobs/jobs.service';
import { Icon, IconName } from '../../shared/icon';
import { JobProgress } from '../../shared/job-progress';
import { AreaMap, Describe } from '../projects/area-map';
import { AnyGeometry, LayoutApi } from '../projects/layout.api';
import { LayoutContext, emptyContext, loadContext } from '../projects/layout-context';
import { buildingFacts } from '../projects/network-facts';
import { Project, ProjectsApi } from '../projects/projects.api';
import { ChecksPanel } from './checks-panel';
import { CompareView } from './compare-view';
import { ConnectionPointForm } from './connection-point-form';
import {
  ConnectionPoint,
  Design,
  DesignApi,
  DesignRun,
  DesignRunDetail,
  Objective,
  TransformerDesign,
  isOptimisation,
} from './design.api';
import { designFacts, feederGeometry, money } from './design-facts';
import { designLayers } from './design-layers';
import { DesignResults } from './design-results';
import { DesignTables } from './design-tables';
import { RunForm, RunRequest } from './run-form';
import { SingleLine } from './single-line';
import { VoltageProfile } from './voltage-profile';

type Tab = 'summary' | 'checks' | 'run' | 'supply';
type View = 'map' | 'single-line' | 'profile' | 'tables';

/**
 * The design step (Phases 2 to 5): the design drawn on the map, as a single line, as a voltage profile or as schedules, with its
 * summary and checks beside it. What is picked in one view is marked in the others. Running, choosing a run and the authority's
 * supply are tabs of the same panel.
 */
@Component({
  selector: 'app-design-page',
  imports: [
    DatePipe,
    AreaMap,
    Icon,
    JobProgress,
    ConnectionPointForm,
    RunForm,
    DesignResults,
    ChecksPanel,
    CompareView,
    SingleLine,
    VoltageProfile,
    DesignTables,
  ],
  host: { class: 'workspace' },
  template: `
    <div class="stage">
      <div class="views" role="group" aria-label="Show the design as">
        @for (v of views; track v.key) {
          <button type="button" [class.on]="view() === v.key" [attr.aria-pressed]="view() === v.key" [disabled]="v.key !== 'map' && !shown()" (click)="view.set(v.key)">
            <app-icon [name]="v.icon" [size]="19" /><span>{{ v.label }}</span>
          </button>
        }
      </div>
      <!-- The map stays alive behind the other views, so coming back to it keeps the zoom. -->
      <div class="view" [class.behind]="view() !== 'map'">
        @if (project(); as p) {
          <app-area-map
            [area]="p.area"
            [stands]="context().stands"
            [buildings]="context().buildings"
            [roads]="context().roads"
            [lv]="layers()?.lv ?? null"
            [network]="layers()?.mv ?? context().network"
            [describe]="describe()"
            [focus]="focus()"
          />
        }
      </div>
      @if (shown(); as d) {
        @switch (view()) {
          @case ('single-line') { <div class="view"><app-single-line [design]="d" [selected]="feeder()" (pick)="pickFeeder($event, true)" (pickTx)="pickTx($event)" /></div> }
          @case ('profile') { <div class="view"><app-voltage-profile [design]="d" [selected]="feeder()" (pick)="pickFeeder($event)" /></div> }
          @case ('tables') { <div class="view"><app-design-tables [design]="d" /></div> }
        }
      }
    </div>

    <aside class="panel">
      <div class="title">
        @if (detail(); as d) {
          <h2>Run {{ d.run.number }}, {{ modeLabel(d.run) }}</h2>
        } @else {
          <h2>Design</h2>
        }
        @if (detail()?.run?.current) { <span class="badge accent">Current</span> }
      </div>
      <div class="seg tabs" role="tablist" aria-label="Design">
        @for (t of tabs; track t.key) {
          <button type="button" role="tab" [class.on]="tab() === t.key" [attr.aria-selected]="tab() === t.key" (click)="tab.set(t.key)">
            {{ t.label }}
            @if (t.key === 'checks' && failures()) { <span class="count">{{ failures() }}</span> }
            @if (t.key === 'supply' && supplyMissing()) { <span class="count">!</span> }
          </button>
        }
      </div>

      @if (problem()) {
        <p class="error" role="alert">{{ problem() }}</p>
      }
      <app-job-progress [job]="job()" [untilDone]="true" />
      @if (detail()?.run?.stale; as stale) {
        <div class="banner warn">
          <span>Out of date: {{ stale }}</span>
          @if (canEdit() && tab() !== 'run') { <button type="button" (click)="tab.set('run')">Run again</button> }
        </div>
      }

      @switch (tab()) {
        @case ('summary') {
          @if (supplyMissing()) {
            <div class="banner warn">
              <span>The authority's supply capacity and three-phase fault level are needed before the bulk studies can run.</span>
              <button type="button" (click)="tab.set('supply')">Enter the supply</button>
            </div>
          }
          @if (optimisation(); as o) {
            <app-compare-view
              [result]="o"
              [selected]="option()"
              (pick)="option.set($event)"
              [canAdopt]="canEdit()"
              [busy]="running()"
              (adopt)="adopt(detail()!.run, $event)"
            />
          }
          @if (shown(); as d) {
            <app-design-results [class.ruled]="optimisation()" [design]="d" [feeder]="feeder()" (pickFeeder)="pickFeeder($event)" (pickTx)="pickTx($event)" (openChecks)="tab.set('checks')" />
          } @else if (loaded()) {
            <p>No design yet.</p>
            @if (canEdit()) { <button type="button" class="primary big" (click)="tab.set('run')">Set up the first run</button> }
          }
        }
        @case ('checks') {
          @if (shown(); as d) { <app-checks-panel [design]="d" (show)="showOnMap($event)" /> } @else { <p class="muted">The checks appear once a design has run.</p> }
        }
      }
      <!-- These two keep what was typed while another tab is open. -->
      <div [hidden]="tab() !== 'run'">
        @if (canEdit()) {
          <app-run-form [busy]="running()" (start)="start($event)" />
        }
        <section class="ruled">
          <h3>Earlier runs</h3>
          <ul class="runs">
            @for (r of runs(); track r.id) {
              <li>
                <button type="button" [class.selected]="detail()?.run?.id === r.id" (click)="open(r)">
                  <span class="which"><strong>Run {{ r.number }}, {{ modeLabel(r) }}</strong><small>{{ r.createdAt | date: 'd MMM, HH:mm' }}{{ r.capex === null ? '' : ', ' + cost(r.capex) }}</small></span>
                  <span class="marks">
                    @if (r.mode === 'optimise') {
                      <span class="badge">Options</span>
                    } @else {
                      <span class="badge" [class.ok]="r.fitToSubmit" [class.danger]="!r.fitToSubmit">{{ r.fitToSubmit ? 'Fit' : r.failures ? r.failures + ' failed' : 'Not fit' }}</span>
                    }
                    @if (r.current) { <span class="badge accent">Current</span> }
                    @if (r.stale) { <span class="badge warn" [title]="r.stale">Stale</span> }
                  </span>
                </button>
              </li>
            } @empty {
              <li class="muted">No runs yet.</li>
            }
          </ul>
        </section>
      </div>
      <app-connection-point-form [hidden]="tab() !== 'supply'" [projectId]="id()" [canEdit]="canEdit()" (pointChange)="supply.set($event ?? 'none')" />
    </aside>
  `,
  styles: `
    .stage { display: grid; grid-template-rows: auto minmax(0, 1fr); }
    .views { display: flex; background: var(--surface); border-bottom: 1px solid var(--border); overflow-x: auto; scrollbar-width: none; }
    .views button { background: none; border: 0; border-radius: 0; color: var(--muted); font-weight: 500; padding: 0 1rem; min-height: 46px; white-space: nowrap; box-shadow: inset 0 -3px 0 transparent; }
    .views button.on { color: var(--accent); box-shadow: inset 0 -3px 0 var(--accent); }
    .views button:focus-visible { outline-offset: -3px; }
    .view { grid-area: 2 / 1; min-width: 0; min-height: 0; position: relative; z-index: 1; }
    .view.behind { z-index: 0; visibility: hidden; }
    .title { display: flex; align-items: center; gap: .6rem; margin-bottom: .75rem; }
    .title h2 { margin: 0; }
    .tabs { display: flex; margin-bottom: 1rem; }
    .tabs button { flex: 1; padding: .3rem .4rem; }
    .count { min-width: 20px; height: 20px; border-radius: 10px; padding: 0 5px; font-size: .8rem; line-height: 20px; background: var(--danger); color: var(--surface); }
    .runs { list-style: none; margin: 0; padding: 0; }
    .runs button { width: 100%; justify-content: space-between; text-align: left; background: none; border: 0; border-top: 1px solid var(--border); border-radius: 0; padding: .55rem .4rem; }
    .runs button:hover { background: var(--surface-2); }
    .runs button.selected { background: var(--accent-soft); }
    .which small { display: block; font-weight: 400; color: var(--muted); }
    .marks { display: flex; flex-wrap: wrap; gap: .3rem; justify-content: flex-end; }
  `,
})
export class DesignPage {
  readonly id = input.required<string>();

  private readonly api = inject(DesignApi);
  private readonly projects = inject(ProjectsApi);
  private readonly jobs = inject(JobsService);
  private readonly destroy = inject(DestroyRef);
  protected readonly canEdit = inject(AuthService).isEngineer;

  private readonly layout = inject(LayoutApi);
  private readonly shell = inject(ProjectContext);

  protected readonly tabs: { key: Tab; label: string }[] = [
    { key: 'summary', label: 'Summary' },
    { key: 'checks', label: 'Checks' },
    { key: 'run', label: 'Runs' },
    { key: 'supply', label: 'Supply' },
  ];
  protected readonly views: { key: View; label: string; icon: IconName }[] = [
    { key: 'map', label: 'Map', icon: 'layout' },
    { key: 'single-line', label: 'Single line', icon: 'single-line' },
    { key: 'profile', label: 'Voltage profile', icon: 'profile' },
    { key: 'tables', label: 'Schedules', icon: 'table' },
  ];
  protected readonly tab = signal<Tab>('summary');
  protected readonly view = signal<View>('map');
  protected readonly cost = money;
  protected readonly project = signal<Project | null>(null);
  protected readonly runs = signal<DesignRun[]>([]);
  protected readonly detail = signal<DesignRunDetail | null>(null);
  protected readonly job = signal<Job | null>(null);
  protected readonly context = signal<LayoutContext>(emptyContext());
  /** The authority's supply: null until it is read, 'none' when nothing is entered. */
  protected readonly supply = signal<ConnectionPoint | 'none' | null>(null);
  protected readonly loaded = signal(false);
  /** The option of an optimisation on show. */
  protected readonly option = signal<Objective>('capex');
  protected readonly feeder = signal<string | null>(null);
  protected readonly focus = signal<AnyGeometry[] | null>(null);
  protected readonly problem = signal<string | null>(null);
  protected readonly running = computed(() => !!this.job() && !isFinished(this.job()!.status));
  protected readonly supplyMissing = computed(() => {
    const p = this.supply();
    return p === 'none' || (p !== null && !p.complete);
  });
  protected readonly optimisation = computed(() => {
    const r = this.detail()?.result ?? null;
    return isOptimisation(r) ? r : null;
  });
  /** The design every view shows: the run's own, or the picked option of an optimisation. */
  protected readonly shown = computed<Design | null>(() => {
    const r = this.detail()?.result ?? null;
    if (!isOptimisation(r)) return r;
    return (r.options.find((o) => o.objective === this.option()) ?? r.options[0])?.design ?? null;
  });
  protected readonly failures = computed(() => this.shown()?.checks.filter((c) => !c.passes).length ?? 0);
  protected readonly layers = computed(() => {
    const d = this.shown();
    return d ? designLayers(d) : null;
  });
  protected readonly describe = computed<Describe>(() => {
    const d = this.shown();
    const facts = d ? designFacts(d) : null;
    return (kind, id) => (kind === 'building' ? buildingFacts(this.context().buildings, id) : (facts?.(kind, id) ?? null));
  });

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => void this.load(id));
    });
    effect(() => {
      this.shown();
      untracked(() => {
        this.feeder.set(null);
        this.focus.set(null);
      });
    });
  }

  /** Marks a feeder in every view; from the single line it also goes to the map. */
  protected pickFeeder(id: string | null, toMap = false): void {
    const d = this.shown();
    this.feeder.set(id);
    this.focus.set(d && id ? feederGeometry(d, id) : null);
    if (toMap) this.view.set('map');
  }

  protected pickTx(t: TransformerDesign): void {
    this.showOnMap([{ type: 'Point', coordinates: t.coordinates }]);
  }

  protected showOnMap(where: AnyGeometry[] | null): void {
    this.feeder.set(null);
    this.focus.set(where);
    if (where) this.view.set('map');
  }

  protected async open(r: DesignRun): Promise<void> {
    await this.select(r);
    this.tab.set('summary');
  }

  protected modeLabel(r: DesignRun): string {
    switch (r.mode) {
      case 'optimise':
        return 'options';
      case 'adopted':
        return `adopted option${r.parentRunId ? ` of run ${this.runs().find((x) => x.id === r.parentRunId)?.number ?? ''}` : ''}`;
      case 'reproduce':
        return `reproduction of run ${this.runs().find((x) => x.id === r.parentRunId)?.number ?? ''}`;
      default:
        return r.construction ?? '';
    }
  }

  private async load(id: string, select?: string): Promise<void> {
    try {
      const [p, status] = await Promise.all([
        firstValueFrom(this.projects.get(id)),
        firstValueFrom(this.api.runs(id)),
      ]);
      this.project.set(p);
      this.runs.set(status.runs);
      if (status.job && !isFinished(status.job.status)) this.watch(status.job);
      else if (status.job?.status === 'failed') this.job.set(status.job);
      const pick =
        status.runs.find((r) => r.id === select) ??
        status.runs.find((r) => r.id === this.detail()?.run.id) ??
        status.runs.find((r) => r.current) ??
        status.runs[0];
      if (pick) await this.select(pick);
      this.loaded.set(true);
      this.context.set(await loadContext(this.layout, id));
    } catch (e) {
      this.problem.set(toApiProblem(e).message);
    }
  }

  protected async select(r: DesignRun): Promise<void> {
    try {
      const d = await firstValueFrom(this.api.run(this.id(), r.id));
      if (isOptimisation(d.result)) this.option.set(d.result.options[0]?.objective ?? 'capex');
      this.detail.set(d);
    } catch (e) {
      this.problem.set(toApiProblem(e).message);
    }
  }

  protected async start(req: RunRequest): Promise<void> {
    this.problem.set(null);
    try {
      this.watch(
        await firstValueFrom(this.api.start(this.id(), req.mode, req.options, req.optimise)),
      );
    } catch (e) {
      const p = toApiProblem(e);
      this.problem.set([p.message, ...Object.values(p.fieldErrors).flat()].join(' '));
    }
  }

  protected watch(job: Job): void {
    this.job.set(job);
    const sub = this.jobs.watch(job.id).subscribe({
      next: (j) => this.job.set(j),
      complete: () => {
        const runId = (this.job()?.result as { runId?: string } | undefined)?.runId;
        this.shell.changed();
        void this.load(this.id(), runId);
        if (runId) this.tab.set('summary');
      },
      error: (e: unknown) => this.problem.set(toApiProblem(e).message),
    });
    this.destroy.onDestroy(() => sub.unsubscribe());
  }

  protected async adopt(run: DesignRun, objective: Objective): Promise<void> {
    try {
      const adopted = await firstValueFrom(this.api.adopt(this.id(), run.id, objective));
      this.shell.changed();
      await this.load(this.id(), adopted.id);
    } catch (e) {
      this.problem.set(toApiProblem(e).message);
    }
  }
}
