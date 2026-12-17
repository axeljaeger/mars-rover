import { nodeCount, NEIGHBOURS_16, toCoord, type GridStep } from './grid';
import { costLowerBound, evaluateMove, type Costmap } from './costmap';

export interface PathOptions {
  /** Allowed moves; defaults to {@link NEIGHBOURS_16} (headings in ~22.5° steps). */
  readonly neighbours?: readonly GridStep[];
  /** Safety valve for huge maps: give up after this many expanded nodes. */
  readonly maxExpansions?: number;
}

export interface PathResult {
  /** Node indices from start to goal (inclusive). */
  readonly nodes: readonly number[];
  readonly cost: number;
  /** Driven distance along the surface in metres. */
  readonly length: number;
  /** Battery energy in joules. */
  readonly energyJ: number;
  /** Steepest pitch (absolute) along the route, degrees. */
  readonly maxPitchDeg: number;
  /** Steepest side tilt along the route, degrees. */
  readonly maxRollDeg: number;
  /** Nodes taken from the open set – a measure of search effort. */
  readonly expanded: number;
}

/**
 * A* on the grid with the costmap's direction-dependent move costs.
 *
 * Nothing here knows about switchbacks: when the wall is steeper than the
 * pitch limit, every head-on move is blocked, so the cheapest legal way down
 * is a zig-zag of diagonal traverses. Serpentines emerge from the cost model.
 *
 * @returns the cheapest route, or `null` if the goal is unreachable.
 */
export function findPath(costmap: Costmap, start: number, goal: number, options: PathOptions = {}): PathResult | null {
  const neighbours = options.neighbours ?? NEIGHBOURS_16;
  const maxExpansions = options.maxExpansions ?? Infinity;
  const n = nodeCount(costmap.field.grid);
  if (start < 0 || start >= n || goal < 0 || goal >= n) throw new RangeError('start/goal outside the grid');
  if (costmap.obstacles[start] || costmap.obstacles[goal]) return null;

  const g = new Float64Array(n).fill(Infinity);
  const cameFrom = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const open = new MinHeap();

  g[start] = 0;
  open.push(start, costLowerBound(costmap, start, goal));
  let expanded = 0;

  while (open.size > 0) {
    const current = open.pop();
    if (closed[current]) continue; // stale heap entry
    if (current === goal) return reconstruct(costmap, cameFrom, start, goal, g[goal], expanded, neighbours);
    closed[current] = 1;
    if (++expanded > maxExpansions) return null;

    const { i, j } = toCoord(costmap.field.grid, current);
    for (const step of neighbours) {
      const move = evaluateMove(costmap, current, step);
      if (move.blocked) continue;
      const next = (j + step.dj) * costmap.field.grid.cols + i + step.di;
      if (closed[next]) continue;
      const tentative = g[current] + move.cost;
      if (tentative < g[next]) {
        g[next] = tentative;
        cameFrom[next] = current;
        open.push(next, tentative + costLowerBound(costmap, next, goal));
      }
    }
  }
  return null;
}

function reconstruct(
  costmap: Costmap,
  cameFrom: Int32Array,
  start: number,
  goal: number,
  cost: number,
  expanded: number,
  neighbours: readonly GridStep[],
): PathResult {
  const nodes = [goal];
  for (let at = goal; at !== start; ) {
    at = cameFrom[at];
    nodes.push(at);
  }
  nodes.reverse();

  let length = 0;
  let energyJ = 0;
  let maxPitchDeg = 0;
  let maxRollDeg = 0;
  const { grid } = costmap.field;
  for (let k = 1; k < nodes.length; k++) {
    const a = toCoord(grid, nodes[k - 1]);
    const b = toCoord(grid, nodes[k]);
    const step = neighbours.find(({ di, dj }) => di === b.i - a.i && dj === b.j - a.j);
    if (!step) throw new Error('path contains a move outside the neighbourhood');
    const move = evaluateMove(costmap, nodes[k - 1], step);
    length += move.length;
    energyJ += move.energyJ;
    maxPitchDeg = Math.max(maxPitchDeg, Math.abs(move.pitchDeg));
    maxRollDeg = Math.max(maxRollDeg, move.rollDeg);
  }
  return { nodes, cost, length, energyJ, maxPitchDeg, maxRollDeg, expanded };
}

/** Binary min-heap of (node, priority) with lazy deletion (duplicates allowed). */
class MinHeap {
  private nodes: number[] = [];
  private priorities: number[] = [];

  get size() {
    return this.nodes.length;
  }

  push(node: number, priority: number) {
    const { nodes, priorities } = this;
    let k = nodes.length;
    nodes.push(node);
    priorities.push(priority);
    while (k > 0) {
      const parent = (k - 1) >> 1;
      if (priorities[parent] <= priority) break;
      nodes[k] = nodes[parent];
      priorities[k] = priorities[parent];
      k = parent;
    }
    nodes[k] = node;
    priorities[k] = priority;
  }

  pop(): number {
    const { nodes, priorities } = this;
    const top = nodes[0];
    const lastNode = nodes.pop() as number;
    const lastPriority = priorities.pop() as number;
    const size = nodes.length;
    if (size === 0) return top;
    let k = 0;
    for (;;) {
      let child = 2 * k + 1;
      if (child >= size) break;
      if (child + 1 < size && priorities[child + 1] < priorities[child]) child++;
      if (priorities[child] >= lastPriority) break;
      nodes[k] = nodes[child];
      priorities[k] = priorities[child];
      k = child;
    }
    nodes[k] = lastNode;
    priorities[k] = lastPriority;
    return top;
  }
}
