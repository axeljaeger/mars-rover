import { describe, expect, it } from 'vitest';
import { CraterParamsSchema, craterProfile, generateCrater, wallWidth } from './crater';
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
  const width = wallWidth(params, params.wallSlopeDeg);
  const rim = params.diameterM / 2;

  it('has a flat floor, a rim crest and an ejecta blanket', () => {
    expect(craterProfile(params, 0, width)).toBe(-params.depthM);
    expect(craterProfile(params, rim - width, width)).toBe(-params.depthM);
    expect(craterProfile(params, rim, width)).toBe(params.rimHeightM);
    expect(craterProfile(params, 2 * rim, width)).toBeCloseTo(params.rimHeightM / 8);
  });

  it('reaches the requested steepest slope at mid-wall', () => {
    const r = rim - width / 2;
    const grade = (craterProfile(params, r + 0.5, width) - craterProfile(params, r - 0.5, width)) / 1;
    expect((Math.atan(grade) * 180) / Math.PI).toBeCloseTo(params.wallSlopeDeg, 1);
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

  /** Steepest slope met when walking straight from the floor over the wall in direction `deg`. */
  const steepestOnRadial = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    let max = 0;
    for (let r = 250; r <= 780; r += 10) max = Math.max(max, slopeAt(Math.cos(rad) * r, Math.sin(rad) * r));
    return max;
  };

  it('is walled by cliffs that no vehicle with a 25°/30° limit can drive', () => {
    const rampDirections = crater.rampAngles.map((a) => (a * 180) / Math.PI);
    for (let deg = 0; deg < 360; deg += 10) {
      const nearRamp = rampDirections.some((r) => Math.abs(((deg - r + 540) % 360) - 180) < 30);
      if (!nearRamp) expect(steepestOnRadial(deg), `wall at ${deg}°`).toBeGreaterThan(40);
    }
  });

  it('has ramps that are drivable, but too steep to drive straight down', () => {
    expect(crater.rampAngles).toHaveLength(2);
    for (const angle of crater.rampAngles) {
      const steepest = steepestOnRadial((angle * 180) / Math.PI);
      expect(steepest).toBeGreaterThan(28);
      expect(steepest).toBeLessThan(36);
    }
  });

  it('puts ore on the gentle crater floor', () => {
    expect(crater.ore).toHaveLength(4);
    for (const deposit of crater.ore) {
      expect(Math.hypot(deposit.x, deposit.z)).toBeLessThan(crater.params.diameterM / 2 - wallWidth(crater.params, crater.params.wallSlopeDeg));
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
    expect(CraterParamsSchema.safeParse({ rampSlopeDeg: 10 }).success).toBe(false);
    expect(CraterParamsSchema.safeParse({ baseDistanceM: 990 }).success).toBe(false);
  });
});
