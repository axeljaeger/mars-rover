import { describe, expect, it } from 'vitest';
import { findPath } from './astar';
import { createCostmap } from './costmap';
import { nearestNode } from './grid';
import { heightAt } from './height-field';
import { generatePlain, ridgeHeight, RidgeSchema } from './plain';
import { computeSlopeField } from './slope';

const ridge = RidgeSchema.parse({ points: [{ x: 0, z: -100 }, { x: 0, z: 100 }], heightM: 12, widthM: 6, taperM: 30 });
const params = { base: { x: -200, z: 0 }, ridges: [ridge], ore: [{ id: 'ore', x: 60, z: 0, tonnes: 3, radiusM: 20 }] };

describe('ridgeHeight', () => {
  it('is full height on the crest and fades at the ends and to the sides', () => {
    expect(ridgeHeight(ridge, { x: 0, z: 0 })).toBeCloseTo(12);
    expect(ridgeHeight(ridge, { x: 0, z: 100 })).toBeCloseTo(0);
    expect(ridgeHeight(ridge, { x: 30, z: 0 })).toBeLessThan(0.1);
  });
});

describe('generatePlain', () => {
  const map = generatePlain(params);
  const slope = computeSlopeField(map.field);

  it('is deterministic', () => {
    const again = generatePlain(params);
    expect(again.field.heights).toEqual(map.field.heights);
    expect(again.obstacles).toEqual(map.obstacles);
  });

  it('levels the pad around the ship and keeps it and the ore free of boulders', () => {
    const { grid } = map.field;
    const pad = heightAt(map.field, map.base);
    expect(Math.abs(heightAt(map.field, { x: -170, z: 20 }) - pad)).toBeLessThan(0.01);
    expect(map.obstacles[nearestNode(grid, map.base)]).toBe(0);
    expect(map.obstacles[nearestNode(grid, { x: 60, z: 0 })]).toBe(0);
  });

  it('makes the ridge flanks too steep to drive while the plain stays gentle', () => {
    const at = (x: number, z: number) => slope.slopeDeg[nearestNode(map.field.grid, { x, z })];
    const flank = Math.max(...Array.from({ length: 9 }, (_, k) => at(-20 + k * 5, 0)));
    // Steeper than any heading can take: above the diagonal-traverse limit of the default vehicle (~37°).
    expect(flank).toBeGreaterThan(40);
    expect(at(-120, 150)).toBeLessThan(10);
  });

  it('leaves a way round the ridge', () => {
    const costmap = createCostmap(map.field, {}, map.obstacles);
    const { grid } = map.field;
    const path = findPath(costmap, nearestNode(grid, { x: -150, z: 0 }), nearestNode(grid, { x: 60, z: 0 }), { recordExpanded: true });
    expect(path).not.toBeNull();
    // A detour: well over the 210 m straight line.
    expect(path!.length).toBeGreaterThan(260);
    expect(path!.expandedNodes!.length).toBeGreaterThan(0);
    expect(path!.expandedNodes!.length).toBeLessThanOrEqual(path!.expanded);
  });
});
