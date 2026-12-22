import { Component, input } from '@angular/core';

/** The Reticula mark: the transformer symbol with its MV line in red and an LV feeder in green. Same artwork as public/icons. */
@Component({
  selector: 'app-brand-mark',
  template: `
    <svg viewBox="0 0 48 48" fill="none" stroke-width="3.6" stroke-linecap="round">
      <path d="M24 3v9" stroke="#ff4d5e" />
      <circle cx="24" cy="18.5" r="7" stroke="currentColor" />
      <circle cx="24" cy="27.5" r="7" stroke="currentColor" />
      <path d="M24 34.5V40M7 40h34M7 40v5M24 40v5M41 40v5" stroke="#35c76a" />
    </svg>
  `,
  host: { 'aria-hidden': 'true', '[style.width.px]': 'size()', '[style.height.px]': 'size()' },
  styles: `:host { display: inline-block; flex: 0 0 auto; line-height: 0; }`,
})
export class BrandMark {
  readonly size = input(28);
}
