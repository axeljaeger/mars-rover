import type { StaticObjectsDto } from '@mars-rover/mars-rover-shared';
import type { StaticObjectsDocument } from './schemas/static-objects.schema';

/** Maps a Mongo document to the API contract, dropping Mongo internals (_id, __v). */
export function toStaticObjectsDto(doc: StaticObjectsDocument): StaticObjectsDto {
  return {
    id: doc._id.toString(),
    name: doc.name,
    nodes: doc.nodes.map(({ stableIndex, name, x, y }) => ({ stableIndex, name, x, y })),
    edges: doc.edges.map(({ stableIndex, from, to }) => ({ stableIndex, from, to })),
    isRunning: doc.isRunning,
  };
}
