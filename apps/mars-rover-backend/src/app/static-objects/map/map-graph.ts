export interface MapNode {
  stableIndex: string;
  name: string;
  x: number;
  y: number;
}

export interface MapEdge {
  stableIndex: string;
  from: string;
  to: string;
}

export interface ResolvedEdge {
  edge: MapEdge;
  from: MapNode;
  to: MapNode;
}

/**
 * Edges whose both ends exist, in document order.
 *
 * The order matters: it defines the thin-instance index of each edge in the
 * GLB and therefore must be the same for the GLB and the edge index map.
 */
export function resolveEdges(nodes: readonly MapNode[], edges: readonly MapEdge[]): ResolvedEdge[] {
  const byId = new Map(nodes.map((node) => [node.stableIndex, node]));
  return edges.flatMap((edge) => {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    return from && to ? [{ edge, from, to }] : [];
  });
}
