import { describe, expect, it } from 'vitest';
import { GridSpecSchema, nearestNode } from './grid';
import { countSwitchbacks } from './route-shape';

const grid = GridSpecSchema.parse({ cols: 101, rows: 101, cellSize: 1, originX: -50, originZ: 0 });
const center = { x: 0, z: 0 };
const route = (points: [number, number][]) => points.map(([x, z]) => nearestNode(grid, { x, z }));

describe('countSwitchbacks', () => {
  it('sees no switchback on a straight radial line', () => {
    expect(countSwitchbacks(grid, route([[0, 100], [0, 90], [0, 80], [0, 70]]), center)).toBe(0);
  });

  it('counts hairpins of a zig-zag', () => {
    const zigzag = route([[0, 100], [-40, 90], [0, 80], [-40, 70], [0, 60]]);
    expect(countSwitchbacks(grid, zigzag, center)).toBe(3);
  });

  it('ignores short jitter', () => {
    const jitter = route([[0, 100], [-40, 95], [-42, 94], [-41, 93], [-80, 88]].map(([x, z]) => [x / 2, z] as [number, number]));
    expect(countSwitchbacks(grid, jitter, center)).toBe(0);
  });
});
