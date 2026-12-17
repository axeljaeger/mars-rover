import { describe, expect, it } from 'vitest';
import { findPath } from './astar';
import { createCostmap } from './costmap';
import { GridSpecSchema, toIndex } from './grid';
import { createHeightField } from './height-field';
import { computeReturnField } from './return-field';

const grid = GridSpecSchema.parse({ cols: 30, rows: 30, cellSize: 5 });
const at = (i: number, j: number) => toIndex(grid, i, j);

describe('computeReturnField', () => {
  it('is zero at the target and follows `next` home', () => {
    const field = computeReturnField(createCostmap(createHeightField(grid, () => 0)), at(5, 5));
    expect(field.cost[at(5, 5)]).toBe(0);
    expect(field.next[at(5, 5)]).toBe(-1);
    let node = at(25, 20);
    for (let steps = 0; node !== at(5, 5) && steps < 100; steps++) node = field.next[node];
    expect(node).toBe(at(5, 5));
  });

  it('matches A* without turn costs from any start', () => {
    const hills = createCostmap(createHeightField(grid, (x, z) => 8 * Math.sin(x / 30) + 5 * Math.cos(z / 25)));
    const field = computeReturnField(hills, at(4, 6));
    for (const start of [at(25, 25), at(10, 28), at(28, 3)]) {
      const path = findPath(hills, start, at(4, 6), { turnPenalty: 0 });
      expect(field.cost[start]).toBeCloseTo(path?.cost ?? NaN, 6);
      expect(field.energyJ[start]).toBeCloseTo(path?.energyJ ?? NaN, 0);
    }
  });

  it('prices the way home uphill, not downhill', () => {
    // Plane rising towards +x: home at the high end costs climbing energy, at the low end it does not.
    const ramp = createCostmap(createHeightField(grid, (x) => x * 0.2));
    const uphill = computeReturnField(ramp, at(29, 15));
    const downhill = computeReturnField(ramp, at(0, 15));
    expect(uphill.energyJ[at(0, 15)]).toBeGreaterThan(2 * downhill.energyJ[at(29, 15)]);
  });

  it('leaves walled-off nodes unreachable', () => {
    const obstacles = new Uint8Array(grid.cols * grid.rows);
    for (let j = 0; j < grid.rows; j++) obstacles[at(15, j)] = 1;
    const field = computeReturnField(createCostmap(createHeightField(grid, () => 0), {}, obstacles), at(5, 5));
    expect(field.cost[at(25, 5)]).toBe(Infinity);
    expect(field.next[at(25, 5)]).toBe(-1);
  });
});
