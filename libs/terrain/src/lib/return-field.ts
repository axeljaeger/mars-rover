import { evaluateMove, type Costmap } from './costmap';
import { inBounds, nodeCount, NEIGHBOURS_16, toIndex, type GridStep } from './grid';
import { MinHeap } from './heap';

/**
 * The way home from everywhere at once: for every node, the cheapest route to
 * one target node and the battery energy it takes.
 */
export interface ReturnField {
  readonly target: number;
  /** Planner cost of the cheapest route to the target; `Infinity` where there is none. */
  readonly cost: Float64Array;
  /**
   * Battery energy in joules along that route, for the costmap's vehicle mass.
   * Driving energy is proportional to mass, so a loaded vehicle needs
   * `energyJ · (mass + load) / mass`.
   */
  readonly energyJ: Float64Array;
  /** Driven length in metres along that route. */
  readonly length: Float64Array;
  /** Next node on the way to the target; -1 at the target and where it is unreachable. */
  readonly next: Int32Array;
}

/**
 * Dijkstra from the target over reversed moves. One search answers "what does
 * it cost to get home from here?" for the whole map – which is what a battery
 * reserve has to know at every step of a sweep, long before the vehicle turns
 * back. Move costs depend on direction, so each reversed edge is priced the
 * way it is driven: from the outer node towards the target.
 *
 * The field ignores turn costs (no heading in the state), so a route planned
 * with `findPath()` and a turn penalty may be slightly dearer; leave a margin.
 */
export function computeReturnField(
  costmap: Costmap,
  target: number,
  neighbours: readonly GridStep[] = NEIGHBOURS_16,
): ReturnField {
  const { grid } = costmap.field;
  const n = nodeCount(grid);
  if (target < 0 || target >= n) throw new RangeError('target outside the grid');
  const cost = new Float64Array(n).fill(Infinity);
  const energyJ = new Float64Array(n).fill(Infinity);
  const length = new Float64Array(n).fill(Infinity);
  const next = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  const open = new MinHeap();

  cost[target] = 0;
  energyJ[target] = 0;
  length[target] = 0;
  open.push(target, 0);
  while (open.size > 0) {
    const node = open.pop();
    if (done[node]) continue;
    done[node] = 1;
    const i = node % grid.cols;
    const j = (node - i) / grid.cols;
    for (const step of neighbours) {
      // The node we could have come from, driving `step` into `node`.
      const fi = i - step.di;
      const fj = j - step.dj;
      if (!inBounds(grid, fi, fj)) continue;
      const from = toIndex(grid, fi, fj);
      if (done[from]) continue;
      const move = evaluateMove(costmap, from, step);
      if (move.blocked) continue;
      const tentative = cost[node] + move.cost;
      if (tentative < cost[from]) {
        cost[from] = tentative;
        energyJ[from] = energyJ[node] + move.energyJ;
        length[from] = length[node] + move.length;
        next[from] = node;
        open.push(from, tentative);
      }
    }
  }
  return { target, cost, energyJ, length, next };
}
