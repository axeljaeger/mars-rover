import { countSwitchbacks, findPath, nearestNode, type WorldPoint } from '@mars-rover/terrain';
import { describe, expect, it } from 'vitest';
import { MissionRun } from './mission-run';
import { createMissionSite, SWITCHBACKS } from './missions';

const site = createMissionSite(SWITCHBACKS);
const { costmap, layout, terrain } = site;
const { grid } = costmap.field;
const field = (id: string) => site.ore.find((o) => o.id === id)!;
const path = (a: WorldPoint, b: WorldPoint) => findPath(costmap, nearestNode(grid, a), nearestNode(grid, b));

/** Plays with the given building orders; idle harvesters take the first field in `order` with ore left. */
const play = (order: readonly string[], builds: ('battery' | 'landingPad' | 'harvester')[] = []) => {
  const run = new MissionRun(site);
  for (let s = 0; s < 6 * 3600 && !run.state.outcome; s += 5) {
    const { harvesters, fields } = run.state;
    for (const h of harvesters.filter((h) => h.phase === 'idle')) {
      const next = order.find((id) => fields.find((f) => f.id === id)!.remainingKg > 20);
      if (next) run.assign(h.id, next);
    }
    if (builds.length && (builds[0] === 'harvester' ? run.orderHarvester() : run.build(builds[0]))) builds.shift();
    run.advance(5);
  }
  // Every order was affordable in time.
  expect(builds).toEqual([]);
  return run;
};

// Whole missions with two harvesters planning with A*: several seconds each on a CI runner.
describe('Switchbacks', { timeout: 30_000 }, () => {
  it('leads into the crater over switchbacks, within the pitch limit', () => {
    const down = path(layout.parking[0], field('crater'))!;
    const up = path(field('crater'), layout.unload.entry)!;
    const wall = { band: [90, 230] as const, minLegM: 25 };
    expect(countSwitchbacks(grid, down.nodes, { x: 0, z: 0 }, wall)).toBeGreaterThanOrEqual(4);
    expect(countSwitchbacks(grid, up.nodes, { x: 0, z: 0 }, wall)).toBeGreaterThanOrEqual(4);
    expect(Math.max(down.maxPitchDeg, up.maxPitchDeg)).toBeLessThanOrEqual(costmap.vehicle.maxPitchDeg);
    // Out of the crater costs far more than into it.
    expect(up.energyJ).toBeGreaterThan(2 * down.energyJ);
  });

  it('needs the crater: the plateau field alone does not reach the goal', () => {
    expect(field('plateau').tonnes * 1000).toBeLessThan(SWITCHBACKS.goalKg);
    expect(field('plateau').tonnes + field('crater').tonnes).toBeGreaterThan(SWITCHBACKS.goalKg / 1000);
    expect(costmap.field.heights[nearestNode(grid, field('crater'))]).toBeLessThan(-60);
    expect(costmap.field.heights[nearestNode(grid, field('plateau'))]).toBeGreaterThan(0);
  });

  it('starts with both solar fields connected', () => {
    const { power, buildings, buildOptions } = new MissionRun(site).state;
    expect(power.solarFields).toBe(2);
    expect(buildings.filter((b) => b.kind === 'solar')).toHaveLength(2);
    expect(buildOptions.map((o) => o.kind)).toEqual(['battery', 'landingPad']);
  });

  it.each([
    { builds: ['landingPad', 'harvester', 'battery'] as const },
    { builds: ['battery', 'landingPad', 'harvester'] as const },
  ])('gives three stars for the cheap ore first, then $builds', ({ builds }) => {
    expect(play(['plateau', 'crater'], [...builds]).state.outcome).toMatchObject({ result: 'complete', stars: 3 });
  });

  it('can be won without building, but not within the par time', () => {
    const run = play(['plateau', 'crater']);
    expect(run.state.outcome).toMatchObject({ result: 'complete', timeStar: false, energyStar: true });
    // The climb makes the reserve bite: some trips turn back before the bin is full.
    expect(run.events.some((e) => e.type === 'turnedBack' && e.reason === 'reserve')).toBe(true);
  });

  it('charges the crater ore for its climb: starting there misses the energy par', () => {
    expect(play(['crater', 'plateau']).state.outcome).toMatchObject({ result: 'complete', timeStar: false, energyStar: false });
  });

  it('refuses a point on the cliff and keeps working', () => {
    const run = new MissionRun(site);
    run.assign('harvester-1', 'plateau');
    run.advance(60);
    const before = run.state.harvesters[0];
    // Half-way up the wall, on the far side from the slump.
    const away = Math.atan2(-terrain.base.z, -terrain.base.x);
    run.move('harvester-1', { x: Math.cos(away) * 170, z: Math.sin(away) * 170 });
    expect(run.events.at(-1)).toMatchObject({ type: 'noRoute', harvesterId: 'harvester-1' });
    expect(run.state.harvesters[0]).toMatchObject({ phase: before.phase, fieldId: 'plateau' });
  });

  it('never leaves the drivable ground, even when ordered off the refinery ramp', () => {
    const run = new MissionRun(site);
    run.assign('harvester-1', 'plateau');
    const h = () => run.state.harvesters[0];
    for (let s = 0; s < 3600 && h().phase !== 'unloading'; s++) run.advance(1);
    for (let s = 0; s < 120 && h().phase === 'unloading'; s++) run.advance(1);
    run.move('harvester-1', field('crater'));
    expect(h().phase).toBe('moving');
    let steepest = 0;
    for (let s = 0; s < 1200 && h().phase === 'moving'; s++) {
      run.advance(1);
      steepest = Math.max(steepest, costmap.slopeDeg[nearestNode(grid, h().position)]);
    }
    expect(h().phase).toBe('idle');
    // 37° is the steepest ground this vehicle can traverse; the cliff is 46°.
    expect(steepest).toBeLessThan(40);
  });
});
