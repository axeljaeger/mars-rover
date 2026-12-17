import { describe, expect, it } from 'vitest';
import { GridSpecSchema } from './grid';
import { createHeightField, heightAt, heightRange, HeightFieldSchema, serializeHeightField } from './height-field';

const grid = GridSpecSchema.parse({ cols: 3, rows: 3, cellSize: 2 });
const plane = createHeightField(grid, (x, z) => 0.5 * x + 2 * z + 1);

describe('createHeightField', () => {
  it('samples the function at every node', () => {
    expect(Array.from(plane.heights)).toEqual([1, 2, 3, 5, 6, 7, 9, 10, 11]);
  });
});

describe('heightAt', () => {
  it('interpolates a plane exactly', () => {
    expect(heightAt(plane, { x: 1, z: 3 })).toBeCloseTo(0.5 + 6 + 1);
    expect(heightAt(plane, { x: 4, z: 4 })).toBeCloseTo(11);
  });

  it('clamps outside the grid', () => {
    expect(heightAt(plane, { x: -10, z: -10 })).toBe(1);
  });
});

describe('HeightFieldSchema', () => {
  it('round-trips through JSON', () => {
    const json = JSON.parse(JSON.stringify(serializeHeightField(plane)));
    const parsed = HeightFieldSchema.parse(json);
    expect(parsed.heights).toBeInstanceOf(Float32Array);
    expect(parsed.heights).toEqual(plane.heights);
  });

  it('rejects a height count that does not match the grid', () => {
    const result = HeightFieldSchema.safeParse({ grid, heights: [1, 2, 3] });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(['heights']);
  });

  it('reports the height range', () => {
    expect(heightRange(plane)).toEqual({ min: 1, max: 11 });
  });
});
