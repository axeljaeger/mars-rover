import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { z } from 'zod';
import { CreateEdgeSchema, RenameStaticObjectsSchema } from '@mars-rover/mars-rover-shared';
import { defineTool, NoInput, registerWebMcpTools } from '../webmcp/webmcp-tool';
import { StaticObjectsEditorStore } from './StaticObjectsEditorStore';

/** Half the edge length of the editor's ground plane. */
const GROUND_EXTENT = 3;
const Coordinate = z.number().min(-GROUND_EXTENT).max(GROUND_EXTENT);

/** WebMCP tools of the map editor. Call from the editor component's injection context. */
export function registerEditorTools() {
  const store = inject(StaticObjectsEditorStore);
  const router = inject(Router);

  const loadedMap = () => {
    const map = store.staticObjects();
    if (!map) throw new Error('The map is still loading, try again in a moment.');
    return map;
  };

  registerWebMcpTools(
    defineTool({
      name: 'get_map',
      description:
        'Returns the map open in the editor: its name, nodes (stableIndex, name, x, y) and edges (stableIndex, from, to). ' +
        'Node and edge ids for the other tools come from here.',
      input: NoInput,
      annotations: { readOnlyHint: true },
      execute: () => loadedMap(),
    }),
    defineTool({
      name: 'add_node',
      description: `Adds a waypoint node at map coordinates (x, y). Both must be within ±${GROUND_EXTENT}.`,
      input: z.object({ x: Coordinate, y: Coordinate }),
      execute: async ({ x, y }) => (await store.addNode(x, y)).nodes.at(-1),
    }),
    defineTool({
      name: 'connect_nodes',
      description: 'Adds a drivable edge between two different nodes, given by their stableIndex. Edges are undirected.',
      input: CreateEdgeSchema,
      execute: async ({ from, to }) => (await store.addEdge(from, to)).edges.at(-1),
    }),
    defineTool({
      name: 'delete_node',
      description: 'Deletes a node and every edge connected to it.',
      input: z.object({ stableIndex: z.string().min(1) }),
      annotations: { consequentialHint: true },
      execute: async ({ stableIndex }) => {
        await store.deleteNode(stableIndex);
      },
    }),
    defineTool({
      name: 'rename_map',
      description: 'Renames the map.',
      // Same schema as the rename form and the backend endpoint.
      input: RenameStaticObjectsSchema,
      execute: async ({ name }) => {
        await store.rename(name);
      },
    }),
    defineTool({
      name: 'start_simulation',
      description: 'Starts the rover simulation for this map and switches to the simulation view.',
      input: NoInput,
      execute: async () => {
        const { id } = loadedMap();
        await store.startSimulation();
        await router.navigate(['/runtime', id]);
      },
    }),
  );
}
