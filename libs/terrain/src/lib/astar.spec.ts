import { describe, expect, it } from 'vitest';
import { findPath } from './astar';
import { createCostmap } from './costmap';
import { generateCrater } from './crater';
import { GridSpecSchema, NEIGHBOURS_8, nearestNode, toCoord, toIndex } from './grid';
import { createHeightField } from './height-field';
import { countSwitchbacks } from './route-shape';
import { degToGrade } from './slope';

const grid = GridSpecSchema.parse({ cols: 30, rows: 30, cellSize: 5 });
const flat = createHeightField(grid, () => 0);
const at = (i: number, j: number) => toIndex(grid, i, j);

describe('findPath on simple terrain', () => {
  it('drives straight across flat ground', () => {
    const path = findPath(createCostmap(flat), at(2, 5), at(20, 5));
    expect(path?.nodes).toHaveLength(19);
    expect(path?.length).toBeCloseTo(90);
    expect(path?.maxPitchDeg).toBe(0);
  });

  it('returns a trivial path when start equals goal', () => {
    expect(findPath(createCostmap(flat), at(3, 3), at(3, 3))?.nodes).toEqual([at(3, 3)]);
  });

  it('detours around obstacles', () => {
    const obstacles = new Uint8Array(grid.cols * grid.rows);
    for (let j = 0; j < 25; j++) obstacles[at(15, j)] = 1;
    const path = findPath(createCostmap(flat, {}, obstacles), at(5, 5), at(25, 5));
    expect(path).not.toBeNull();
    expect(path?.nodes.every((n) => !obstacles[n])).toBe(true);
    expect(Math.max(...(path?.nodes ?? []).map((n) => toCoord(grid, n).j))).toBeGreaterThanOrEqual(25);
  });

  it('returns null when the goal is walled off', () => {
    const obstacles = new Uint8Array(grid.cols * grid.rows);
    for (let j = 0; j < grid.rows; j++) obstacles[at(15, j)] = 1;
    expect(findPath(createCostmap(flat, {}, obstacles), at(5, 5), at(25, 5))).toBeNull();
  });

  it('charges direction-dependent costs: uphill costs more than the way back', () => {
    const hill = createCostmap(createHeightField(grid, (_x, z) => degToGrade(8) * z));
    const up = findPath(hill, at(10, 2), at(10, 25));
    const down = findPath(hill, at(10, 25), at(10, 2));
    expect(up && down).toBeTruthy();
    expect(up?.energyJ).toBeGreaterThan(5 * (down?.energyJ ?? 0));
    expect(up?.cost).toBeGreaterThan(down?.cost ?? 0);
  });

  it('respects the neighbourhood option', () => {
    const path = findPath(createCostmap(flat), at(0, 0), at(4, 2), { neighbours: NEIGHBOURS_8 });
    expect(path?.nodes).toHaveLength(5);
  });

  it('charges turns, so a detour-free route keeps its heading', () => {
    const straight = findPath(createCostmap(flat), at(2, 2), at(20, 11));
    const headings = new Set<string>();
    const nodes = straight?.nodes ?? [];
    for (let k = 1; k < nodes.length; k++) headings.add(String(nodes[k] - nodes[k - 1]));
    // 18 × 9 cells is exactly one knight-move direction: no zig-zag between two headings.
    expect(headings.size).toBe(1);
  });

  it('can plan without heading state', () => {
    expect(findPath(createCostmap(flat), at(2, 5), at(20, 5), { turnPenalty: 0 })?.length).toBeCloseTo(90);
  });

  it('gives up after maxExpansions', () => {
    expect(findPath(createCostmap(flat), at(0, 0), at(29, 29), { maxExpansions: 10 })).toBeNull();
  });
});

describe('findPath in the crater', () => {
  // 10 m cells keep the test fast; the debug view uses 5 m.
  const crater = generateCrater({ cellSize: 10 });
  const { grid } = crater.field;
  const start = nearestNode(grid, crater.base);
  const wall = { band: [250, 760] as const };

  it('reaches every ore deposit within the 25° pitch limit, zig-zagging down the gentlest stretch of wall', () => {
    const costmap = createCostmap(crater.field, { vehicle: { maxPitchDeg: 25 } }, crater.obstacles);
    for (const ore of crater.ore) {
      const path = findPath(costmap, start, nearestNode(grid, ore));
      expect(path, ore.id).not.toBeNull();
      expect(path?.maxPitchDeg).toBeLessThanOrEqual(25);
      expect(path?.maxRollDeg).toBeLessThanOrEqual(30);
      // Nobody told the planner about serpentines: they emerge from the costs.
      expect(countSwitchbacks(grid, path?.nodes ?? [], crater.center, wall), ore.id).toBeGreaterThanOrEqual(2);
    }
  });

  it('turn penalty trades grid jitter for long traverses across the whole ramp', () => {
    const costmap = createCostmap(crater.field, {}, crater.obstacles);
    const goal = nearestNode(grid, crater.ore[0]);
    const jittery = findPath(costmap, start, goal, { turnPenalty: 0 });
    const serpentine = findPath(costmap, start, goal);
    const turns = (nodes: readonly number[]) => {
      let count = 0;
      for (let k = 2; k < nodes.length; k++) if (nodes[k] - nodes[k - 1] !== nodes[k - 1] - nodes[k - 2]) count++;
      return count;
    };
    expect(turns(serpentine?.nodes ?? [])).toBeLessThan(turns(jittery?.nodes ?? []) * 0.7);
    expect(countSwitchbacks(grid, serpentine?.nodes ?? [], crater.center, wall)).toBeGreaterThanOrEqual(3);
  });

  it('drives (almost) straight down when the vehicle could climb the ramp head-on', () => {
    const climber = createCostmap(crater.field, { vehicle: { maxPitchDeg: 40, maxRollDeg: 40 } }, crater.obstacles);
    const careful = createCostmap(crater.field, { vehicle: { maxPitchDeg: 25 } }, crater.obstacles);
    const goal = nearestNode(grid, crater.ore[0]);
    const steep = findPath(climber, start, goal);
    const zigzag = findPath(careful, start, goal);
    expect(steep?.maxPitchDeg).toBeGreaterThan(25);
    expect(countSwitchbacks(grid, steep?.nodes ?? [], crater.center, wall)).toBeLessThanOrEqual(1);
    expect(steep?.length).toBeLessThan(zigzag?.length ?? 0);
  });

  it('cannot get in at all if the whole wall is cliff', () => {
    const noRamps = generateCrater({ cellSize: 10, rampSlopeDeg: 44 });
    const costmap = createCostmap(noRamps.field, {}, noRamps.obstacles);
    expect(findPath(costmap, nearestNode(grid, noRamps.base), nearestNode(grid, noRamps.ore[0]))).toBeNull();
  });
});
