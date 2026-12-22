import { Routes } from '@angular/router';
import { authGuard, engineerGuard, onlineGuard } from './core/auth/guards';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./features/auth/login').then((m) => m.Login) },
  {
    path: 'offline',
    loadComponent: () => import('./features/offline/offline').then((m) => m.Offline),
  },
  {
    path: '',
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'projects' },
      {
        path: 'projects',
        canActivate: [onlineGuard],
        loadComponent: () => import('./features/projects/project-list').then((m) => m.ProjectList),
      },
      {
        path: 'projects/new',
        canActivate: [engineerGuard, onlineGuard],
        loadComponent: () => import('./features/projects/project-edit').then((m) => m.ProjectEdit),
      },
      {
        // The frame around a project's screens: its steps, in order. No guard here, because the field screen works offline.
        path: 'projects/:id',
        loadComponent: () => import('./features/projects/project-shell').then((m) => m.ProjectShell),
        children: [
          {
            path: '',
            pathMatch: 'full',
            canActivate: [onlineGuard],
            loadComponent: () => import('./features/projects/project-edit').then((m) => m.ProjectEdit),
          },
          {
            // Works offline from the project data kept on the device (plan item 1.8).
            path: 'field',
            loadComponent: () => import('./features/field/field-page').then((m) => m.FieldPage),
          },
          {
            path: 'loads',
            canActivate: [onlineGuard],
            loadComponent: () => import('./features/field/loads-page').then((m) => m.LoadsPage),
          },
          {
            path: 'network',
            canActivate: [onlineGuard],
            loadComponent: () => import('./features/projects/network-page').then((m) => m.NetworkPage),
          },
          {
            path: 'design',
            canActivate: [onlineGuard],
            loadComponent: () => import('./features/design/design-page').then((m) => m.DesignPage),
          },
          ...(['documents', 'review', 'assistant'] as const).map((section) => ({
            path: section,
            canActivate: section === 'documents' ? [onlineGuard] : [engineerGuard, onlineGuard],
            data: { section },
            loadComponent: () => import('./features/design/output-page').then((m) => m.OutputPage),
          })),
        ],
      },
      {
        path: 'rates',
        canActivate: [engineerGuard, onlineGuard],
        loadComponent: () => import('./features/design/rates-page').then((m) => m.RatesPage),
      },
      {
        path: 'users',
        canActivate: [engineerGuard, onlineGuard],
        loadComponent: () => import('./features/auth/users-page').then((m) => m.UsersPage),
      },
      {
        path: 'system',
        loadComponent: () => import('./features/system/system-status').then((m) => m.SystemStatus),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
