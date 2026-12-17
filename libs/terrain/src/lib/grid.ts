import { z } from 'zod';

/**
 * A regular grid of sample points on the ground plane.
 *
 * Conventions (shared by every module in this library):
 * - World axes: `x` = east, `z` = north, height is `y` (Babylon's convention).
 * - Node `(i, j)` sits at `x = originX + i * cellSize`, `z = originZ + j * cellSize`.
 * - Nodes are stored row-major: `index = j * cols + i`.
 *
 * The routing works on these nodes directly ("grid instead of graph"): there is
 * no hand-made waypoint graph, every node is a potential waypoint.
 */
export const GridSpecSchema = z
  .object({
    cols: z.int().min(2).max(4096).describe('Number of nodes along x'),
    rows: z.int().min(2).max(4096).describe('Number of nodes along z'),
    cellSize: z.number().positive().describe('Distance between neighbouring nodes in metres'),
    originX: z.number().finite().default(0).describe('World x of node (0, 0)'),
    originZ: z.number().finite().default(0).describe('World z of node (0, 0)'),
  })
  .meta({ id: 'GridSpec' });

export type GridSpec = z.output<typeof GridSpecSchema>;

export interface GridCoord {
  i: number;
  j: number;
}

export interface WorldPoint {
  x: number;
  z: number;
}

export const nodeCount = (grid: GridSpec) => grid.cols * grid.rows;

export const inBounds = (grid: GridSpec, i: number, j: number) =>
  i >= 0 && j >= 0 && i < grid.cols && j < grid.rows;

export const toIndex = (grid: GridSpec, i: number, j: number) => j * grid.cols + i;

export const toCoord = (grid: GridSpec, index: number): GridCoord => ({
  i: index % grid.cols,
  j: Math.floor(index / grid.cols),
});

export const nodeToWorld = (grid: GridSpec, i: number, j: number): WorldPoint => ({
  x: grid.originX + i * grid.cellSize,
  z: grid.originZ + j * grid.cellSize,
});

/** Fractional grid coordinates of a world point (not clamped, not rounded). */
export const worldToGrid = (grid: GridSpec, { x, z }: WorldPoint): GridCoord => ({
  i: (x - grid.originX) / grid.cellSize,
  j: (z - grid.originZ) / grid.cellSize,
});

/** Index of the node closest to a world point, clamped to the grid. */
export function nearestNode(grid: GridSpec, point: WorldPoint): number {
  const { i, j } = worldToGrid(grid, point);
  const ci = Math.min(grid.cols - 1, Math.max(0, Math.round(i)));
  const cj = Math.min(grid.rows - 1, Math.max(0, Math.round(j)));
  return toIndex(grid, ci, cj);
}

/** A grid move as a step in node units. */
export interface GridStep {
  readonly di: number;
  readonly dj: number;
}

/** The eight king moves. Headings come in 45° steps. */
export const NEIGHBOURS_8: readonly GridStep[] = [
  { di: 1, dj: 0 },
  { di: 1, dj: 1 },
  { di: 0, dj: 1 },
  { di: -1, dj: 1 },
  { di: -1, dj: 0 },
  { di: -1, dj: -1 },
  { di: 0, dj: -1 },
  { di: 1, dj: -1 },
];

/**
 * King moves plus the eight knight moves. Headings come in ~22.5° steps, which
 * matters on slopes: a vehicle that may not climb straight up can pick a
 * shallower traverse than the 45° diagonal.
 */
export const NEIGHBOURS_16: readonly GridStep[] = [
  ...NEIGHBOURS_8,
  { di: 2, dj: 1 },
  { di: 1, dj: 2 },
  { di: -1, dj: 2 },
  { di: -2, dj: 1 },
  { di: -2, dj: -1 },
  { di: -1, dj: -2 },
  { di: 1, dj: -2 },
  { di: 2, dj: -1 },
];
