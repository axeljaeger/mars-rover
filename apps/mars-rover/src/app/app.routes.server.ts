import { RenderMode, ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [
  {
    path: 'editor/:staticObjectsId',
    renderMode: RenderMode.Client,
  },
  {
    path: 'runtime/:staticObjectsId',
    renderMode: RenderMode.Client,
  },
  {
    path: 'mission/:missionId',
    renderMode: RenderMode.Client,
  },
  {
    path: 'lab/crater',
    renderMode: RenderMode.Client,
  },
  {
    path: 'maps',
    renderMode: RenderMode.Server,
  },
  {
    path: '**',
    renderMode: RenderMode.Prerender,
  },
];
