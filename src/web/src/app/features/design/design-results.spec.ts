import { TestBed } from '@angular/core/testing';
import { DesignResults } from './design-results';
import { design } from './testing';

function render(d = design()) {
  TestBed.configureTestingModule({ imports: [DesignResults] });
  const f = TestBed.createComponent(DesignResults);
  f.componentRef.setInput('design', d);
  f.detectChanges();
  return f;
}

describe('DesignResults', () => {
  it('says why the design is not fit to submit', () => {
    const text = (render().nativeElement as HTMLElement).querySelector(
      '.banner.danger',
    )!.textContent!;
    expect(text).toContain('Not fit to submit');
    expect(text).toContain('1 failed check');
    expect(text).toContain('not inspected');
    expect(text).toContain('Bulk studies did not run');
    expect(text).toContain('1 placeholder rules value');
  });

  it('says a fit design is fit and marks indicative costs as estimates', () => {
    const el = render(design({ fit_to_submit: true, placeholders: [], not_inspected: [] }))
      .nativeElement as HTMLElement;
    expect(el.querySelector('.banner.ok')!.textContent).toContain('Fit to submit');
    expect(el.textContent).toContain('Estimate.');
  });
});
