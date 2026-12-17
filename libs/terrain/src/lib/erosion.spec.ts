import { describe, expect, it } from 'vitest';
import { thermalErosion } from './erosion';
import { GridSpecSchema, toIndex } from './grid';
import { createHeightField, heightRange } from './height-field';
import { computeSlopeField } from './slope';

const grid = GridSpecSchema.parse({ cols: 41, rows: 41, cellSize: 1 });
/** A 10 m step: a vertical cliff along x = 20. */
const cliff = () => createHeightField(grid, (x) => (x < 20 ? 10 : 0));
const total = (heights: Float32Array) => heights.reduce((a, b) => a + b, 0);

describe('thermalErosion', () => {
  it('relaxes a cliff towards the angle of repose and keeps the mass', () => {
    const field = cliff();
    const before = total(field.heights);
    thermalErosion(field, { talusDeg: 35, iterations: 200 });
    const slope = computeSlopeField(field);
    expect(Math.max(...slope.slopeDeg.slice(grid.cols * 5, grid.cols * 35))).toBeLessThan(45);
    expect(total(field.heights)).toBeCloseTo(before, 0);
    expect(heightRange(field).max).toBeLessThanOrEqual(10);
  });

  it('leaves slopes below the angle of repose alone', () => {
    const field = createHeightField(grid, (x) => 0.3 * x);
    const before = Float32Array.from(field.heights);
    thermalErosion(field, { talusDeg: 35, iterations: 20 });
    expect(field.heights).toEqual(before);
  });

  it('does not touch frozen nodes', () => {
    const field = cliff();
    const frozen = new Uint8Array(grid.cols * grid.rows);
    const pinned = toIndex(grid, 19, 20);
    frozen[pinned] = 1;
    thermalErosion(field, { talusDeg: 35, iterations: 50, frozen });
    expect(field.heights[pinned]).toBe(10);
  });
});
