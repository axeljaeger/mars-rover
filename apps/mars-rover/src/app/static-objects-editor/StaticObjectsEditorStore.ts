import { computed, effect, inject, Injector, type Resource } from '@angular/core';
import { patchState, signalStore, withComputed, withMethods, withProps, withState } from '@ngrx/signals';
import type { StaticObjectsDto } from '@mars-rover/mars-rover-shared';
import {
  staticObjectsControllerAddEdge,
  staticObjectsControllerAddNode,
  staticObjectsControllerDeleteEdge,
  staticObjectsControllerDeleteNode,
  staticObjectsControllerRenameStaticObjects,
  staticObjectsControllerStartSimulation,
} from '@mars-rover-api';
import { ApiOptionsService } from '../api-options.service';
import { injectStaticObjectsResource } from '../static-objects/static-objects.resources';

export type ToolMode = 'select' | 'add' | 'edge';

type EditorState = {
  toolMode: ToolMode;
  /** Number of commands currently in flight. */
  pendingCommands: number;
};

/**
 * Editor store: owns *UI state* and *commands*.
 *
 * The map itself is server state and lives in the route resource
 * (`staticObjects`, see static-objects.resources.ts). Commands call the API and
 * then `reload()` the resource, so there is exactly one source of truth for the
 * document and no hand-written cache synchronisation.
 *
 * Provide it at the routed component so it picks up that route's resources.
 */
/** Resolves once the resource is no longer loading. */
function settled(resource: Resource<unknown>, injector: Injector): Promise<void> {
  return new Promise((resolve) => {
    const watcher = effect(
      () => {
        if (!resource.isLoading()) {
          watcher.destroy();
          resolve();
        }
      },
      { injector, manualCleanup: true },
    );
  });
}

export const StaticObjectsEditorStore = signalStore(
  withState<EditorState>({ toolMode: 'select', pendingCommands: 0 }),
  withProps(() => ({
    staticObjectsResource: injectStaticObjectsResource(),
    _api: inject(ApiOptionsService),
    _injector: inject(Injector),
  })),
  withComputed(({ staticObjectsResource, pendingCommands }) => ({
    staticObjects: computed<StaticObjectsDto | null>(() =>
      staticObjectsResource.hasValue() ? (staticObjectsResource.value() ?? null) : null,
    ),
    isBusy: computed(() => pendingCommands() > 0 || staticObjectsResource.isLoading()),
  })),
  withMethods((store) => {
    const requireId = () => {
      const id = store.staticObjects()?.id;
      if (!id) throw new Error('Map is not loaded yet');
      return id;
    };

    /**
     * Runs a command against the loaded map, then reloads the route resource and
     * waits for it, so callers (UI and WebMCP tools) observe the new state.
     */
    const command = async <T extends { data: StaticObjectsDto }>(run: (id: string) => Promise<T>): Promise<StaticObjectsDto> => {
      patchState(store, (s) => ({ pendingCommands: s.pendingCommands + 1 }));
      try {
        const { data } = await run(requireId());
        store.staticObjectsResource.reload();
        await settled(store.staticObjectsResource, store._injector);
        return data;
      } finally {
        patchState(store, (s) => ({ pendingCommands: s.pendingCommands - 1 }));
      }
    };

    const options = () => ({ ...store._api.options, throwOnError: true as const });

    return {
      setToolMode: (toolMode: ToolMode) => patchState(store, { toolMode }),

      rename: (name: string) =>
        command((id) => staticObjectsControllerRenameStaticObjects({ ...options(), path: { id }, body: { name } })),

      addNode: (x: number, y: number) =>
        command((id) =>
          staticObjectsControllerAddNode({
            ...options(),
            path: { id },
            body: { name: `Node ${(store.staticObjects()?.nodes.length ?? 0) + 1}`, x, y },
          }),
        ),

      deleteNode: (stableIndex: string) =>
        command((id) => staticObjectsControllerDeleteNode({ ...options(), path: { id, stableIndex } })),

      addEdge: (from: string, to: string) =>
        command((id) => staticObjectsControllerAddEdge({ ...options(), path: { id }, body: { from, to } })),

      deleteEdge: (stableIndex: string) =>
        command((id) => staticObjectsControllerDeleteEdge({ ...options(), path: { id, stableIndex } })),

      startSimulation: () =>
        command((id) => staticObjectsControllerStartSimulation({ ...options(), path: { id } })),
    };
  }),
);
