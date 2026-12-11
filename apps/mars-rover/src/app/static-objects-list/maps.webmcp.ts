import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { z } from 'zod';
import { CreateStaticObjectsSchema, ObjectIdSchema } from '@mars-rover/mars-rover-shared';
import { staticObjectsControllerCreateStaticObjects } from '@mars-rover-api';
import { ApiOptionsService } from '../api-options.service';
import { injectStaticObjectsListResource } from '../static-objects/static-objects.resources';
import { defineTool, NoInput, registerWebMcpTools } from '../webmcp/webmcp-tool';

/** WebMCP tools of the map list. Call from the list component's injection context. */
export function registerMapListTools() {
  const maps = injectStaticObjectsListResource();
  const router = inject(Router);
  const api = inject(ApiOptionsService);

  registerWebMcpTools(
    defineTool({
      name: 'list_maps',
      description: 'Lists all rover maps with id, name, number of nodes/edges and whether a simulation is running.',
      input: NoInput,
      annotations: { readOnlyHint: true },
      execute: () =>
        (maps.hasValue() ? (maps.value() ?? []) : []).map(({ id, name, nodes, edges, isRunning }) => ({
          id,
          name,
          nodes: nodes.length,
          edges: edges.length,
          isRunning,
        })),
    }),
    defineTool({
      name: 'create_map',
      description: 'Creates a new, empty map and opens it in the editor.',
      input: CreateStaticObjectsSchema,
      execute: async (body) => {
        const { data } = await staticObjectsControllerCreateStaticObjects({ ...api.options, body, throwOnError: true });
        await router.navigate(['/editor', data.id]);
        return { id: data.id };
      },
    }),
    defineTool({
      name: 'open_map',
      description: 'Opens a map, either in the editor or in the simulation view.',
      input: z.object({ id: ObjectIdSchema, view: z.enum(['editor', 'runtime']).default('editor') }),
      execute: async ({ id, view }) => {
        await router.navigate([`/${view}`, id]);
      },
    }),
  );
}
