import {
  staticObjectsControllerGetEdgeIndexMap,
  staticObjectsControllerGetNodeIndexMap,
} from '@mars-rover-api';
import type { IndexMapEntryDto } from '@mars-rover/mars-rover-shared';

export interface IndexMaps {
  thinToStable: Map<number, string>;
  stableToThin: Map<string, number>;
}

const toIndexMaps = (entries: IndexMapEntryDto[]): IndexMaps => ({
  thinToStable: new Map(entries.map((e) => [e.thinInstanceIndex, e.stableIndex])),
  stableToThin: new Map(entries.map((e) => [e.stableIndex, e.thinInstanceIndex])),
});

/** Maps between Babylon thin-instance indices and stable node/edge ids of a map GLB. */
export async function fetchIndexMaps(id: string): Promise<{ nodes: IndexMaps; edges: IndexMaps }> {
  const [nodes, edges] = await Promise.all([
    staticObjectsControllerGetNodeIndexMap({ path: { id }, throwOnError: true }),
    staticObjectsControllerGetEdgeIndexMap({ path: { id }, throwOnError: true }),
  ]);
  return { nodes: toIndexMaps(nodes.data), edges: toIndexMaps(edges.data) };
}
