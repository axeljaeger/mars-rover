import { inject, type Signal } from '@angular/core';
import { Router } from '@angular/router';
import { DriveToNodeSchema, type VehiclePositionEvent } from '@mars-rover/mars-rover-shared';
import { staticObjectsControllerStopSimulation } from '@mars-rover-api';
import { ApiOptionsService } from '../api-options.service';
import { defineTool, NoInput, registerWebMcpTools } from '../webmcp/webmcp-tool';

/** WebMCP tools of the simulation view. Call from the runtime component's injection context. */
export function registerRuntimeTools(
  staticObjectsId: () => string,
  vehicle: Signal<VehiclePositionEvent | null>,
  driveTo: (targetNodeId: string) => Promise<void>,
) {
  const router = inject(Router);
  const api = inject(ApiOptionsService);

  registerWebMcpTools(
    defineTool({
      name: 'get_vehicle_state',
      description:
        'Returns the rover position (x, y), heading in radians, the node it last reached, its target and the remaining path.',
      input: NoInput,
      annotations: { readOnlyHint: true },
      execute: () => vehicle() ?? { error: 'No position received yet' },
    }),
    defineTool({
      name: 'drive_to_node',
      description: 'Sends the rover along the shortest path to the given node (stableIndex).',
      input: DriveToNodeSchema,
      execute: ({ targetNodeId }) => driveTo(targetNodeId),
    }),
    defineTool({
      name: 'stop_simulation',
      description: 'Stops the simulation and returns to the map list.',
      input: NoInput,
      execute: async () => {
        await staticObjectsControllerStopSimulation({ ...api.options, path: { id: staticObjectsId() }, throwOnError: true });
        await router.navigate(['/maps']);
      },
    }),
  );
}
