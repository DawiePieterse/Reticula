import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { ConnectivityService } from '../../core/connectivity.service';
import { ProjectContext } from '../../core/project-context';
import { run } from '../design/testing';
import { FieldSync } from '../field/sync/field-sync.service';
import { ProjectShell, designState } from './project-shell';

async function setup(online: boolean, engineer = true) {
  const kept = { projectId: 'p1', projectName: 'Soshanguve' };
  TestBed.configureTestingModule({
    imports: [ProjectShell],
    providers: [
      provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ConnectivityService, useValue: { online: signal(online) } },
      { provide: AuthService, useValue: { isEngineer: () => engineer } },
      { provide: FieldSync, useValue: { snapshot: signal(kept), queued: signal(0) } },
    ],
  });
  const f = TestBed.createComponent(ProjectShell);
  f.componentRef.setInput('id', 'p1');
  f.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne('/api/assistant/status').flush({ enabled: false, model: null, reason: 'off' });
  const settle = async () => { await new Promise((r) => setTimeout(r)); await f.whenStable(); };
  return { http, settle, el: f.nativeElement as HTMLElement, name: TestBed.inject(ProjectContext).name };
}

describe('ProjectShell', () => {
  it('names the project and shows what is open at each step', async () => {
    const { http, settle, el, name } = await setup(true);
    http.expectOne('/api/projects/p1').flush({ id: 'p1', name: 'Ext 19' });
    http.expectOne('/api/projects/p1/layout-summary').flush({ stands: 4, buildings: 3 });
    http.expectOne('/api/projects/p1/field-progress').flush({ buildings: 3, outstanding: 2, buildingsWithoutLoad: 0 });
    // One part failing leaves its step without a mark; the rest still show.
    http.expectOne('/api/projects/p1/design-runs').flush(null, { status: 500, statusText: 'Error' });
    await settle();
    expect(name()).toBe('Ext 19');
    const steps = [...el.querySelectorAll('.rail a')];
    expect(steps.map((s) => s.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['Layout', '2 Field', 'Loads', 'LV network', 'Design', 'Documents', 'Sign-off']);
    expect(steps.map((s) => s.querySelector('.state')?.className.replace('state', '').trim() ?? '')).toEqual(['done', 'todo', 'done', '', '', '', '']);
  });

  it('offline, keeps only the field screen and names the project from the tablet', async () => {
    const { http, settle, el, name } = await setup(false);
    await settle();
    http.verify();
    expect(name()).toBe('Soshanguve');
    expect([...el.querySelectorAll('.rail a')].map((a) => a.textContent!.trim())).toEqual(['Field']);
    expect(el.querySelectorAll('.rail .off')).toHaveLength(6);
  });

  it('hides sign-off from an inspector', async () => {
    const { el } = await setup(false, false);
    expect(el.textContent).not.toContain('Sign-off');
  });

  it('puts an out-of-date design before its result', () => {
    expect(designState([run({ fitToSubmit: true, stale: 'The loads changed.' })])!.tone).toBe('todo');
    expect(designState([run({ failures: 2 })])).toMatchObject({ tone: 'bad', text: '2' });
    expect(designState([run({ current: false })])).toBeNull();
  });
});

describe('ProjectShell refresh', () => {
  it('reads the steps again when a screen reports a change', async () => {
    const { http, settle } = await setup(true);
    const answer = () => ['', '/layout-summary', '/field-progress', '/design-runs'].forEach((p) => http.expectOne(`/api/projects/p1${p}`).flush(p === '/design-runs' ? { runs: [], job: null } : {}));
    answer();
    await settle();
    TestBed.inject(ProjectContext).changed();
    await settle();
    answer();
    http.verify();
  });
});
