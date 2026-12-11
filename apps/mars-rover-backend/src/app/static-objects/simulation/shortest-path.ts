import type { MapEdge, MapNode } from '../map/map-graph';

/**
 * Dijkstra over the (undirected) map graph, weighted by euclidean edge length.
 *
 * @returns the node ids from `startId` to `targetId` (both included), or `null`
 *          if the target is unreachable.
 */
export function shortestPath(
  nodes: readonly MapNode[],
  edges: readonly MapEdge[],
  startId: string,
  targetId: string,
): string[] | null {
  const byId = new Map(nodes.map((node) => [node.stableIndex, node]));
  if (!byId.has(startId) || !byId.has(targetId)) return null;

  const neighbours = new Map<string, string[]>(nodes.map((node) => [node.stableIndex, []]));
  for (const { from, to } of edges) {
    if (!byId.has(from) || !byId.has(to)) continue;
    neighbours.get(from)!.push(to);
    neighbours.get(to)!.push(from);
  }

  const length = (a: string, b: string) => {
    const [p, q] = [byId.get(a)!, byId.get(b)!];
    return Math.hypot(p.x - q.x, p.y - q.y);
  };

  const distance = new Map<string, number>([[startId, 0]]);
  const previous = new Map<string, string>();
  const open = new Set([startId]);
  const done = new Set<string>();

  // Maps are small (tens of nodes), a linear scan beats a heap in clarity.
  while (open.size > 0) {
    const current = [...open].reduce((best, id) => (distance.get(id)! < distance.get(best)! ? id : best));
    if (current === targetId) break;
    open.delete(current);
    done.add(current);

    for (const next of neighbours.get(current)!) {
      if (done.has(next)) continue;
      const candidate = distance.get(current)! + length(current, next);
      if (candidate < (distance.get(next) ?? Infinity)) {
        distance.set(next, candidate);
        previous.set(next, current);
        open.add(next);
      }
    }
  }

  if (!distance.has(targetId)) return null;

  const path = [targetId];
  while (path[0] !== startId) path.unshift(previous.get(path[0])!);
  return path;
}
