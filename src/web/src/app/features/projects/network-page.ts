import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { toApiProblem } from '../../core/api-problem';
import { AuthService } from '../../core/auth/auth.service';
import { AreaMap, Describe } from './area-map';
import { AnyGeometry } from './layout.api';
import { LayoutContext, emptyContext, loadContext } from './layout-context';
import { LayoutApi } from './layout.api';
import { LvLayers, LvNetwork } from './lv-network.api';
import { LvNetworkPanel } from './lv-network-panel';
import { buildingFacts, networkFacts } from './network-facts';
import { Project, ProjectsApi } from './projects.api';

/** The LV network step: the routes marked in the field joined into feeders, on the map, with what to fix beside it. */
@Component({
  selector: 'app-network-page',
  imports: [AreaMap, LvNetworkPanel],
  host: { class: 'workspace' },
  template: `
    <div class="stage">
      <app-area-map
        [area]="project()?.area ?? null"
        [stands]="context().stands"
        [buildings]="context().buildings"
        [roads]="context().roads"
        [network]="context().network"
        [lv]="lv()"
        [describe]="describe()"
        [focus]="focus()"
      />
    </div>
    <aside class="panel">
      @if (problem()) { <p class="error" role="alert">{{ problem() }}</p> }
      <app-lv-network [projectId]="id()" [canEdit]="canEdit()" (layersChange)="lv.set($event)" (networkChange)="network.set($event)" (focusFeeder)="show($event)" />
    </aside>
  `,
})
export class NetworkPage {
  /** Route parameter. */
  readonly id = input.required<string>();

  private readonly projects = inject(ProjectsApi);
  private readonly layout = inject(LayoutApi);
  protected readonly canEdit = inject(AuthService).isEngineer;
  protected readonly project = signal<Project | null>(null);
  protected readonly context = signal<LayoutContext>(emptyContext());
  protected readonly lv = signal<LvLayers | null>(null);
  protected readonly network = signal<LvNetwork | null>(null);
  protected readonly focus = signal<AnyGeometry[] | null>(null);
  protected readonly problem = signal<string | null>(null);
  protected readonly describe = computed<Describe>(() => {
    const n = this.network();
    const facts = n ? networkFacts(n) : null;
    return (kind, id) => (kind === 'building' ? buildingFacts(this.context().buildings, id) : (facts?.(kind, id) ?? null));
  });

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => void this.load(id));
    });
  }

  protected show(feeder: string | null): void {
    this.focus.set(feeder ? (this.lv()?.branches.features ?? []).filter((b) => b.properties.feeder === feeder).map((b) => b.geometry) : null);
  }

  private async load(id: string): Promise<void> {
    try {
      this.project.set(await firstValueFrom(this.projects.get(id)));
      this.context.set(await loadContext(this.layout, id));
    } catch (e) {
      this.problem.set(toApiProblem(e).message);
    }
  }
}
