import { Component, inject, input, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { toApiProblem } from '../../core/api-problem';
import { BrandMark } from '../../shared/brand';
import { AuthService } from '../../core/auth/auth.service';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, BrandMark],
  template: `
    <form class="login card" [formGroup]="form" (ngSubmit)="submit()">
      <app-brand-mark [size]="52" />
      <h2>Sign in to Reticula</h2>
      <p class="muted">Electrical reticulation design, from site inspection to submission.</p>
      <label>Email <input type="email" formControlName="email" autocomplete="username" /></label>
      <label>Password <input type="password" formControlName="password" autocomplete="current-password" /></label>
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
      <button type="submit" class="primary" [disabled]="form.invalid || busy()">{{ busy() ? 'Signing in…' : 'Sign in' }}</button>
    </form>
  `,
  styles: `.login { max-width: 25rem; margin: 9vh auto; padding: 1.75rem; } h2 { margin: .75rem 0 .25rem; } p { margin: 0 0 1.25rem; } .login button { width: 100%; }`,
})
export class Login {
  readonly returnUrl = input<string>();

  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async submit(): Promise<void> {
    if (this.form.invalid) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const { email, password } = this.form.getRawValue();
      await this.auth.login(email, password);
      await this.router.navigateByUrl(this.returnUrl() || '/projects');
    } catch (e) {
      this.error.set(toApiProblem(e).message);
    } finally {
      this.busy.set(false);
    }
  }
}
