import type { Route } from '@angular/router';
import { createDocumentGuard } from './guards/create-document.guard';
import { EmptyRouteComponent } from './empty-route/EmptyRoute';

export const appRoutes: Route[] = [
  {
    path: 'maps',
    loadComponent: () =>
      import('./static-objects-list/StaticObjectsList').then((m) => m.StaticObjectsList),
  },
  {
    path: 'editor/:staticObjectsId',
    loadComponent: () =>
      import('./static-objects-editor/StaticObjectsEditor').then((m) => m.StaticObjectsEditor),
  },
  {
    path: 'runtime/:staticObjectsId',
    loadComponent: () =>
      import('./static-objects-runtime/StaticObjectsRuntime').then((m) => m.StaticObjectsRuntime),
  },
  {
    path: 'operator',
    loadComponent: () =>
      import('./operator/Operator').then((m) => m.Operator),
  },
  { path: 'new', canActivate: [createDocumentGuard], component: EmptyRouteComponent },
  { path: '', redirectTo: '/maps', pathMatch: 'full' },
];