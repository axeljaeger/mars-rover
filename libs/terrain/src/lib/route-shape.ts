import { nodeToWorld, toCoord, type GridSpec, type WorldPoint } from './grid';

/**
 * Counts switchbacks (hairpin turns) of a route on a slope around `center`.
 *
 * Every segment is split into a radial part (towards/away from the centre)
 * and a tangential part (around it). On a serpentine road down a crater wall,
 * the tangential direction keeps flipping while the radial direction stays
 * the same. Segments with a small tangential share are ignored, and so are
 * flips separated by less than `minLegM` metres of travel, so that grid
 * jitter does not count as a hairpin.
 */
export function countSwitchbacks(
  grid: GridSpec,
  nodes: readonly number[],
  center: WorldPoint,
  { band = [0, Infinity] as readonly [number, number], minLegM = 30 } = {},
): number {
  let switchbacks = 0;
  let side = 0;
  let leg = 0;
  for (let k = 1; k < nodes.length; k++) {
    const a = nodeAt(grid, nodes[k - 1]);
    const b = nodeAt(grid, nodes[k]);
    const r = Math.hypot(a.x - center.x, a.z - center.z);
    if (r < band[0] || r > band[1]) continue;
    const rx = (a.x - center.x) / r;
    const rz = (a.z - center.z) / r;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const tangential = -rz * dx + rx * dz;
    leg += Math.hypot(dx, dz);
    if (Math.abs(tangential) < 0.3 * Math.hypot(dx, dz)) continue;
    const s = Math.sign(tangential);
    if (side !== 0 && s !== side && leg >= minLegM) {
      switchbacks++;
      leg = 0;
    }
    if (s !== side) {
      side = s;
      leg = 0;
    }
  }
  return switchbacks;
}

const nodeAt = (grid: GridSpec, index: number) => {
  const { i, j } = toCoord(grid, index);
  return nodeToWorld(grid, i, j);
};
