import { z } from 'zod';
import { GridSpecSchema, inBounds, nodeCount, toIndex, worldToGrid, type GridSpec, type WorldPoint } from './grid';

/**
 * Terrain heights on a {@link GridSpec}, one value (metres) per node.
 *
 * At runtime heights live in a `Float32Array`: a 400 × 400 map is 160 000
 * samples and gets read millions of times during a search. On the wire
 * (JSON, files) they are a plain number array; {@link HeightFieldSchema}
 * validates that shape and converts it.
 */
export interface HeightField {
  readonly grid: GridSpec;
  readonly heights: Float32Array;
}

export const HeightFieldSchema = z
  .object({
    grid: GridSpecSchema,
    heights: z.array(z.number().finite()),
  })
  .refine((field) => field.heights.length === field.grid.cols * field.grid.rows, {
    message: 'heights must contain exactly cols * rows values',
    path: ['heights'],
  })
  .transform((field): HeightField => ({ grid: field.grid, heights: Float32Array.from(field.heights) }))
  .meta({ id: 'HeightField' });

/** Plain-JSON form of a height field, the inverse of {@link HeightFieldSchema}. */
export const serializeHeightField = (field: HeightField) => ({
  grid: field.grid,
  heights: Array.from(field.heights),
});

/** Builds a height field by sampling `height(x, z)` at every node. */
export function createHeightField(grid: GridSpec, height: (x: number, z: number) => number): HeightField {
  const heights = new Float32Array(nodeCount(grid));
  for (let j = 0; j < grid.rows; j++) {
    for (let i = 0; i < grid.cols; i++) {
      heights[toIndex(grid, i, j)] = height(grid.originX + i * grid.cellSize, grid.originZ + j * grid.cellSize);
    }
  }
  return { grid, heights };
}

/** Height of node (i, j), with coordinates clamped to the grid edge. */
export function nodeHeight({ grid, heights }: HeightField, i: number, j: number): number {
  const ci = Math.min(grid.cols - 1, Math.max(0, i));
  const cj = Math.min(grid.rows - 1, Math.max(0, j));
  return heights[toIndex(grid, ci, cj)];
}

/** Bilinearly interpolated height at a world point; points outside the grid use the edge value. */
export function heightAt(field: HeightField, point: WorldPoint): number {
  const { grid } = field;
  const g = worldToGrid(grid, point);
  const i = Math.min(grid.cols - 1, Math.max(0, g.i));
  const j = Math.min(grid.rows - 1, Math.max(0, g.j));
  const i0 = Math.min(grid.cols - 2, Math.floor(i));
  const j0 = Math.min(grid.rows - 2, Math.floor(j));
  const fi = i - i0;
  const fj = j - j0;
  const h00 = nodeHeight(field, i0, j0);
  const h10 = nodeHeight(field, i0 + 1, j0);
  const h01 = nodeHeight(field, i0, j0 + 1);
  const h11 = nodeHeight(field, i0 + 1, j0 + 1);
  return (h00 * (1 - fi) + h10 * fi) * (1 - fj) + (h01 * (1 - fi) + h11 * fi) * fj;
}

export const isInside = (field: HeightField, point: WorldPoint) => {
  const { i, j } = worldToGrid(field.grid, point);
  return inBounds(field.grid, Math.floor(i), Math.floor(j)) && i <= field.grid.cols - 1 && j <= field.grid.rows - 1;
};

/** Lowest and highest sample. */
export function heightRange({ heights }: HeightField): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const h of heights) {
    if (h < min) min = h;
    if (h > max) max = h;
  }
  return { min, max };
}
