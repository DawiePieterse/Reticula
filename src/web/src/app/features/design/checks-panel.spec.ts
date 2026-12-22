import { TestBed } from '@angular/core/testing';
import { AnyGeometry } from '../projects/layout.api';
import { ChecksPanel, limitShare } from './checks-panel';
import { design } from './testing';

function render(d = design()) {
  TestBed.configureTestingModule({ imports: [ChecksPanel] });
  const f = TestBed.createComponent(ChecksPanel);
  f.componentRef.setInput('design', d);
  const shown: (AnyGeometry[] | null)[] = [];
  f.componentInstance.show.subscribe((g) => shown.push(g));
  f.detectChanges();
  TestBed.tick();
  f.detectChanges();
  return { f, shown, el: f.nativeElement as HTMLElement };
}

describe('ChecksPanel', () => {
  it('opens on the failures, first in their group, with clause and formula when picked', () => {
    const { f, el, shown } = render();
    expect(el.textContent).toContain('1 failed of 3 checks');
    const rows = [...el.querySelectorAll('li')];
    expect(rows.map((r) => r.querySelector('.badge')!.textContent)).toEqual(['Fail', 'Pass']);
    (rows[0].querySelector('button') as HTMLButtonElement).click();
    f.detectChanges();
    expect(el.querySelector('.why')!.textContent).toContain('NRS 048-2');
    expect(el.querySelector('.why')!.textContent).toContain('lv.vdrop.herman-beta.v1');
    expect(shown).toEqual([[{ type: 'Point', coordinates: [28.102, -25.52] }]]);
  });

  it('filters to failing checks', () => {
    const { f, el } = render();
    expect(el.querySelectorAll('.group')).toHaveLength(2);
    (el.querySelector('label.inline input') as HTMLInputElement).click();
    f.detectChanges();
    expect(el.querySelectorAll('.group')).toHaveLength(1);
    expect(el.querySelectorAll('li')).toHaveLength(1);
  });

  it('reads a clearance the other way round: the limit is a floor', () => {
    const base = design().checks[0];
    expect(limitShare({ ...base, category: 'lv_drop', value: 4, limit: 8 })).toBe(0.5);
    expect(limitShare({ ...base, category: 'oh_clearance', value: 11, limit: 5.5 })).toBe(0.5);
    expect(limitShare({ ...base, limit: null })).toBeNull();
  });
});
