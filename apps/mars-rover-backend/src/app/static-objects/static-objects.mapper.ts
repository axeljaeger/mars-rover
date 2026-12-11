import type { StaticObjectsDto } from '@mars-rover/mars-rover-shared';
import { StaticObjectsDocument } from './schemas/static-objects.schema';

export function toStaticObjectsDto(m: StaticObjectsDocument): StaticObjectsDto {
  const id = (m.id ?? m._id)?.toString();

  return {
    id,
    name: m.name,
    nodes: (m.nodes ?? []).map(n => ({
      stableIndex: n.stableIndex,
      name: n.name,
      x: n.x,
      y: n.y,
    })),
    edges: (m.edges ?? []).map(e => ({
      stableIndex: e.stableIndex,
      from: e.from,
      to: e.to,
    })),
    isRunning: !!m.isRunning,
  };
}
