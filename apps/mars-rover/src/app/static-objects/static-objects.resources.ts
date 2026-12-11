import { inject, resource, type Resource } from '@angular/core';
import { ActivatedRoute, nonBlocking, type ResourceContext } from '@angular/router';
import type { StaticObjectsDto } from '@mars-rover/mars-rover-shared';
import {
  staticObjectsControllerGetStaticObject,
  staticObjectsControllerGetStaticObjects,
} from '@mars-rover-api';
import { ApiOptionsService } from '../api-options.service';

/**
 * Router resources own the *server state* of a page: they are keyed by the URL,
 * start loading while the route activates, get aborted on navigation and can be
 * `reload()`ed after a command changed the data.
 *
 * UI state (tool mode, selection, …) stays in the component-level signal store.
 */

/** Route resources for `editor/:staticObjectsId` and `runtime/:staticObjectsId`. */
export const staticObjectsRouteResources = (ctx: ResourceContext) => {
  const api = inject(ApiOptionsService);
  return {
    staticObjects: nonBlocking(
      resource({
        params: () => ctx.params()['staticObjectsId'] as string,
        loader: async ({ params: id, abortSignal }) =>
          (await staticObjectsControllerGetStaticObject({
            ...api.options,
            path: { id },
            signal: abortSignal,
            throwOnError: true,
          })).data,
      }),
    ),
  };
};

/** Route resources for `maps`. */
export const staticObjectsListRouteResources = () => {
  const api = inject(ApiOptionsService);
  return {
    staticObjectsList: nonBlocking(
      resource({
        loader: async ({ abortSignal }) =>
          (await staticObjectsControllerGetStaticObjects({
            ...api.options,
            signal: abortSignal,
            throwOnError: true,
          })).data,
      }),
    ),
  };
};

type RouterResource<T> = Resource<T> & { reload(): boolean };

function injectRouteResource<T>(name: string): RouterResource<T> {
  const res = inject(ActivatedRoute).resources?.[name];
  if (!res) {
    throw new Error(`Route has no resource named "${name}". Did you add it to the route's "resources"?`);
  }
  return res as RouterResource<T>;
}

export const injectStaticObjectsResource = () =>
  injectRouteResource<StaticObjectsDto | null | undefined>('staticObjects');

export const injectStaticObjectsListResource = () =>
  injectRouteResource<StaticObjectsDto[] | undefined>('staticObjectsList');
