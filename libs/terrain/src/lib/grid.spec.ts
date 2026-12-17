import { describe, expect, it } from 'vitest';
import { GridSpecSchema, NEIGHBOURS_16, NEIGHBOURS_8, nearestNode, nodeToWorld, toCoord, toIndex, worldToGrid } from './grid';

const grid = GridSpecSchema.parse({ cols: 4, rows: 3, cellSize: 10, originX: -15, originZ: -10 });

describe('GridSpecSchema', () => {
  it('fills in a zero origin', () => {
    expect(GridSpecSchema.parse({ cols: 2, rows: 2, cellSize: 1 })).toMatchObject({ originX: 0, originZ: 0 });
  });

  it('rejects degenerate grids', () => {
    expect(GridSpecSchema.safeParse({ cols: 1, rows: 5, cellSize: 1 }).success).toBe(false);
    expect(GridSpecSchema.safeParse({ cols: 5, rows: 5, cellSize: 0 }).success).toBe(false);
    expect(GridSpecSchema.safeParse({ cols: 2.5, rows: 5, cellSize: 1 }).success).toBe(false);
  });
});

describe('grid coordinates', () => {
  it('round-trips index and coordinate', () => {
    expect(toIndex(grid, 3, 2)).toBe(11);
    expect(toCoord(grid, 11)).toEqual({ i: 3, j: 2 });
  });

  it('converts between nodes and world points', () => {
    expect(nodeToWorld(grid, 1, 2)).toEqual({ x: -5, z: 10 });
    expect(worldToGrid(grid, { x: -5, z: 10 })).toEqual({ i: 1, j: 2 });
  });

  it('finds the nearest node and clamps to the grid', () => {
    expect(nearestNode(grid, { x: -6, z: 4 })).toBe(toIndex(grid, 1, 1));
    expect(nearestNode(grid, { x: 1000, z: -1000 })).toBe(toIndex(grid, 3, 0));
  });
});

describe('neighbourhoods', () => {
  it('has unique steps covering 8 and 16 headings', () => {
    const headings = (steps: typeof NEIGHBOURS_16) =>
      new Set(steps.map(({ di, dj }) => Math.round((Math.atan2(dj, di) * 180) / Math.PI)));
    expect(headings(NEIGHBOURS_8).size).toBe(8);
    expect(headings(NEIGHBOURS_16).size).toBe(16);
  });
});
