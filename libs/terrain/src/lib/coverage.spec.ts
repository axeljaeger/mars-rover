import { describe, expect, it } from 'vitest';
import { createCostmap } from './costmap';
import { planCoverage } from './coverage';
import { generateCrater } from './crater';
import { GridSpecSchema, nearestNode } from './grid';
import { createHeightField } from './height-field';
import { planMission } from './mission';
import { degToGrade } from './slope';

const grid = GridSpecSchema.parse({ cols: 61, rows: 61, cellSize: 2, originX: -60, originZ: -60 });
const area = { center: { x: 0, z: 0 }, radiusM: 30 };
const flat = createCostmap(createHeightField(grid, () => 0));

/** Lane direction folded into [0°, 90°]: 0 = east-west, 90 = north-south. */
const fold = (deg: number) => Math.min(deg % 180, 180 - (deg % 180));

describe('planCoverage', () => {
  it('sweeps a flat disc in parallel lanes one swath apart', () => {
    const plan = planCoverage(flat, area);
    expect(plan).not.toBeNull();
    expect(plan?.coveredShare).toBeGreaterThan(0.95);
    // 60 m wide, 4 m lanes: 15 lanes, 14 turns.
    expect(plan?.segments).toHaveLength(15);
    expect(plan?.turns).toBe(14);
    // Roughly the disc area divided by the swath, plus the turns.
    expect(plan?.length).toBeGreaterThan((Math.PI * 30 ** 2) / 4);
    expect(plan?.length).toBeLessThan((Math.PI * 30 ** 2) / 4 + 15 * 4 + 40);
  });

  it('drives lanes alternately back and forth', () => {
    const plan = planCoverage(flat, area, { headingStepDeg: 90 });
    const [first, second] = plan?.segments ?? [];
    const direction = (s: readonly { x: number }[]) => Math.sign(s[s.length - 1].x - s[0].x);
    expect(direction(first)).toBe(-direction(second));
  });

  it('lays lanes along the contour lines of a slope', () => {
    // Rises 12° towards north: climbing lanes would waste energy every second lane.
    const slope = createCostmap(createHeightField(grid, (_x, z) => degToGrade(12) * z));
    const plan = planCoverage(slope, area);
    expect(fold(plan?.headingDeg ?? 90)).toBeLessThanOrEqual(15);
  });

  it('splits lanes around boulders and never drives through one', () => {
    const obstacles = new Uint8Array(grid.cols * grid.rows);
    for (let j = 25; j <= 35; j++) for (let i = 28; i <= 32; i++) obstacles[j * grid.cols + i] = 1;
    const rocky = createCostmap(createHeightField(grid, () => 0), {}, obstacles);
    const plan = planCoverage(rocky, area);
    expect(plan?.turns).toBeGreaterThan(14);
    for (const p of plan?.path ?? []) expect(obstacles[nearestNode(grid, p)]).toBe(0);
    expect(plan?.coveredShare).toBeGreaterThan(0.75);
  });

  it('returns null when nothing in the field is drivable', () => {
    const wall = createCostmap(createHeightField(grid, (x) => degToGrade(60) * x));
    expect(planCoverage(wall, area)).toBeNull();
  });
});

describe('planMission in the crater', () => {
  const crater = generateCrater({ cellSize: 10 });
  const costmap = createCostmap(crater.field, {}, crater.obstacles);
  const deposit = crater.ore[0];

  it('drives out, sweeps the ore field and comes back', () => {
    const mission = planMission(costmap, crater.base, { center: deposit, radiusM: deposit.radiusM });
    expect(mission).not.toBeNull();
    if (!mission) return;
    expect(mission.coverage.coveredShare).toBeGreaterThan(0.8);
    expect(mission.length).toBeCloseTo(mission.outbound.length + mission.coverage.length + mission.inbound.length);
    // Going home means climbing 270 m: far more energy than coming down.
    expect(mission.inbound.energyJ).toBeGreaterThan(3 * mission.outbound.energyJ);
  });
});
