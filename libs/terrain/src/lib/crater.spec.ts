import { describe, expect, it } from 'vitest';
import { CraterParamsSchema, craterProfile, generateCrater } from './crater';
import { nearestNode } from './grid';
import { heightAt, heightRange } from './height-field';
import { fractalNoise, seededRandom } from './noise';
import { computeSlopeField } from './slope';

// A coarser grid keeps the tests fast; the shape does not depend on resolution.
const crater = generateCrater({ cellSize: 10 });
const slope = computeSlopeField(crater.field);
const slopeAt = (x: number, z: number) => slope.slopeDeg[nearestNode(crater.field.grid, { x, z })];

describe('noise', () => {
  it('is deterministic per seed', () => {
    expect([seededRandom(3)(), seededRandom(3)()]).toEqual([seededRandom(3)(), seededRandom(3)()]);
    expect(seededRandom(3)()).not.toBe(seededRandom(4)());
    expect(fractalNoise(1, 0.3, 0.7)).toBe(fractalNoise(1, 0.3, 0.7));
  });

  it('stays within [-1, 1]', () => {
    for (let k = 0; k < 500; k++) {
      expect(Math.abs(fractalNoise(9, k * 0.173, k * 0.311))).toBeLessThanOrEqual(1);
    }
  });
});

describe('craterProfile', () => {
  const params = CraterParamsSchema.parse({});
  it('has a flat floor, a rim crest and an ejecta blanket', () => {
    expect(craterProfile(params, 0)).toBe(-params.depthM);
    expect(craterProfile(params, params.floorDiameterM / 2)).toBe(-params.depthM);
    expect(craterProfile(params, params.diameterM / 2)).toBe(params.rimHeightM);
    expect(craterProfile(params, params.diameterM)).toBeCloseTo(params.rimHeightM / 8);
  });
});

describe('generateCrater', () => {
  it('is reproducible and depends on the seed', () => {
    const again = generateCrater({ cellSize: 10 });
    expect(again.field.heights).toEqual(crater.field.heights);
    expect(again.ore).toEqual(crater.ore);
    expect(generateCrater({ cellSize: 10, seed: 8 }).base).not.toEqual(crater.base);
  });

  it('builds a 2 km map around a ~1.5 km crater', () => {
    const { grid } = crater.field;
    expect(grid.cols).toBe(201);
    expect(grid.originX).toBe(-1000);
    const { min, max } = heightRange(crater.field);
    expect(min).toBeLessThan(-130);
    expect(max).toBeGreaterThan(35);
    expect(max).toBeLessThan(50);
  });

  it('has a wall too steep to climb head-on with a 25° limit, but not a cliff', () => {
    let steepest = 0;
    for (let a = 0; a < 360; a += 15) {
      const rad = (a * Math.PI) / 180;
      let lineMax = 0;
      for (let r = 350; r <= 760; r += 10) lineMax = Math.max(lineMax, slopeAt(Math.cos(rad) * r, Math.sin(rad) * r));
      // Every radial line crosses the wall above the limit, so there is no straight way in.
      expect(lineMax, `wall at ${a}°`).toBeGreaterThan(27);
      steepest = Math.max(steepest, lineMax);
    }
    expect(steepest).toBeLessThan(40);
  });

  it('puts ore on the gentle crater floor', () => {
    expect(crater.ore).toHaveLength(4);
    for (const deposit of crater.ore) {
      expect(Math.hypot(deposit.x, deposit.z)).toBeLessThan(crater.params.floorDiameterM / 2);
      expect(heightAt(crater.field, deposit)).toBeLessThan(-crater.params.depthM + 10);
      expect(slopeAt(deposit.x, deposit.z)).toBeLessThan(8);
    }
  });

  it('lands the ship on a level pad outside the rim', () => {
    expect(Math.hypot(crater.base.x, crater.base.z)).toBeGreaterThan(crater.params.diameterM / 2);
    const h = heightAt(crater.field, crater.base);
    for (const [dx, dz] of [[20, 0], [0, 20], [-20, 0], [0, -20]]) {
      expect(heightAt(crater.field, { x: crater.base.x + dx, z: crater.base.z + dz })).toBeCloseTo(h, 3);
    }
  });

  it('validates parameters', () => {
    expect(CraterParamsSchema.safeParse({ floorDiameterM: 2000 }).success).toBe(false);
    expect(CraterParamsSchema.safeParse({ baseDistanceM: 990 }).success).toBe(false);
  });
});
