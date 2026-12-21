import type { Route } from '@angular/router';
import {
  staticObjectsListRouteResources,
  staticObjectsRouteResources,
} from './static-objects/static-objects.resources';

export const appRoutes: Route[] = [
  {
    path: 'maps',
    resources: staticObjectsListRouteResources,
    loadComponent: () =>
      import('./static-objects-list/StaticObjectsList').then((m) => m.StaticObjectsList),
  },
  {
    path: 'editor/:staticObjectsId',
    resources: staticObjectsRouteResources,
    loadComponent: () =>
      import('./static-objects-editor/StaticObjectsEditor').then((m) => m.StaticObjectsEditor),
  },
  {
    path: 'runtime/:staticObjectsId',
    resources: staticObjectsRouteResources,
    loadComponent: () =>
      import('./static-objects-runtime/StaticObjectsRuntime').then((m) => m.StaticObjectsRuntime),
  },
  {
    path: 'mission/:missionId',
    loadComponent: () => import('./mission/MissionPage').then((m) => m.MissionPage),
  },
  {
    path: 'lab/crater',
    loadComponent: () => import('./terrain-lab/TerrainLab').then((m) => m.TerrainLab),
  },
  { path: '', redirectTo: '/maps', pathMatch: 'full' },
];
