import { nodeCount, NEIGHBOURS_16, toCoord, type GridStep } from './grid';
import { costLowerBound, evaluateMove, type Costmap } from './costmap';

export interface PathOptions {
  /** Allowed moves; defaults to {@link NEIGHBOURS_16} (headings in ~22.5° steps). */
  readonly neighbours?: readonly GridStep[];
  /**
   * Cost of a 180° change of heading; smaller turns cost `(angle / 180°)²` of it.
   * Turning on a slope costs time and is where vehicles slip, so the planner
   * prefers few, long traverses with clean hairpins over grid jitter.
   * 0 disables heading tracking (plain A*, much less memory). Default 40.
   */
  readonly turnPenalty?: number;
  /** Safety valve for huge maps: give up after this many expanded states. */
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
  /** States taken from the open set – a measure of search effort. */
  readonly expanded: number;
}

/**
 * A* on the grid with the costmap's direction-dependent move costs.
 *
 * A search state is a node plus the heading the vehicle arrived with, so that
 * turns can be charged. Nothing here knows about switchbacks: when the ramp
 * is steeper than the pitch limit, every head-on move is blocked, the cheapest
 * legal way down is a traverse, and the turn penalty makes the traverses run
 * across the whole ramp. Serpentines emerge from the cost model.
 *
 * @returns the cheapest route, or `null` if the goal is unreachable.
 */
export function findPath(costmap: Costmap, start: number, goal: number, options: PathOptions = {}): PathResult | null {
  const neighbours = options.neighbours ?? NEIGHBOURS_16;
  const turnPenalty = options.turnPenalty ?? 40;
  const maxExpansions = options.maxExpansions ?? Infinity;
  const { grid } = costmap.field;
  const n = nodeCount(grid);
  if (start < 0 || start >= n || goal < 0 || goal >= n) throw new RangeError('start/goal outside the grid');
  if (costmap.obstacles[start] || costmap.obstacles[goal]) return null;

  // Headings 0..m-1 = arrived via neighbours[h]; m = no heading yet (start).
  const m = neighbours.length;
  const headings = turnPenalty > 0 ? m + 1 : 1;
  const heading = (h: number) => (turnPenalty > 0 ? h : 0);
  const turnCost = turnCosts(neighbours, turnPenalty);

  // Move costs depend only on node and step; cache them, every node is reached with several headings.
  const moveCost = new Float64Array(n * m).fill(NaN);
  const costOf = (node: number, h: number) => {
    const k = node * m + h;
    let cost = moveCost[k];
    if (Number.isNaN(cost)) cost = moveCost[k] = evaluateMove(costmap, node, neighbours[h]).cost;
    return cost;
  };

  const states = n * headings;
  const g = new Float64Array(states).fill(Infinity);
  const cameFrom = new Int32Array(states).fill(-1);
  const closed = new Uint8Array(states);
  const open = new MinHeap();

  const startState = start * headings + heading(m);
  g[startState] = 0;
  open.push(startState, costLowerBound(costmap, start, goal));
  let expanded = 0;

  while (open.size > 0) {
    const state = open.pop();
    if (closed[state]) continue; // stale heap entry
    const node = Math.floor(state / headings);
    if (node === goal) return reconstruct(costmap, cameFrom, state, headings, g[state], expanded, neighbours);
    closed[state] = 1;
    if (++expanded > maxExpansions) return null;

    const arrived = turnPenalty > 0 ? state % headings : m;
    const i = node % grid.cols;
    const j = (node - i) / grid.cols;
    for (let h = 0; h < m; h++) {
      const cost = costOf(node, h);
      if (cost === Infinity) continue;
      const step = neighbours[h];
      const next = ((j + step.dj) * grid.cols + i + step.di) * headings + heading(h);
      if (closed[next]) continue;
      const tentative = g[state] + cost + (arrived < m ? turnCost[arrived * m + h] : 0);
      if (tentative < g[next]) {
        g[next] = tentative;
        cameFrom[next] = state;
        open.push(next, tentative + costLowerBound(costmap, Math.floor(next / headings), goal));
      }
    }
  }
  return null;
}

/** `penalty · (angle / π)²` for every pair of steps, row-major. */
function turnCosts(neighbours: readonly GridStep[], penalty: number): Float64Array {
  const m = neighbours.length;
  const table = new Float64Array(m * m);
  for (let a = 0; a < m; a++) {
    for (let b = 0; b < m; b++) {
      const angle = Math.abs(
        Math.atan2(
          neighbours[a].di * neighbours[b].dj - neighbours[a].dj * neighbours[b].di,
          neighbours[a].di * neighbours[b].di + neighbours[a].dj * neighbours[b].dj,
        ),
      );
      table[a * m + b] = penalty * (angle / Math.PI) ** 2;
    }
  }
  return table;
}

function reconstruct(
  costmap: Costmap,
  cameFrom: Int32Array,
  goalState: number,
  headings: number,
  cost: number,
  expanded: number,
  neighbours: readonly GridStep[],
): PathResult {
  const nodes: number[] = [];
  for (let state = goalState; state !== -1; state = cameFrom[state]) nodes.push(Math.floor(state / headings));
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
