import { computeReturnField, createCostmap, generateCrater, nearestNode, type OreDeposit, type ReturnField } from '@mars-rover/terrain';
import { beforeAll, describe, expect, it } from 'vitest';
import { addBuildingObstacles, layoutBase } from './base-layout';
import { HarvesterSim, type HarvestSite, type HarvesterSpec, type SimEvent } from './harvester-sim';

/** Route planning takes about a second per A* on the full crater. */
const SLOW = { timeout: 120_000 };

const run = (sim: HarvesterSim, hours: number, until?: (sim: HarvesterSim) => boolean) => {
  for (let s = 0; s < hours * 3600; s += 5) {
    sim.advance(5);
    if (until?.(sim)) break;
  }
  return sim;
};

const ofType = <T extends SimEvent['type']>(sim: HarvesterSim, type: T) =>
  sim.events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

describe('HarvesterSim on the crater', () => {
  let site: HarvestSite & { field: OreDeposit };
  let returnField: ReturnField;
  const sim = (spec: Partial<HarvesterSpec> = {}) => new HarvesterSim(site, spec, { returnField });

  beforeAll(() => {
    const crater = generateCrater({ seed: 7, padRadiusM: 55 });
    const layout = layoutBase(crater.base, crater.center);
    const obstacles = addBuildingObstacles(crater.field.grid, crater.obstacles, layout.buildings);
    const costmap = createCostmap(crater.field, {}, obstacles);
    site = { costmap, dock: layout.dock, unload: layout.unload, field: crater.ore[0] };
    returnField = computeReturnField(costmap, nearestNode(costmap.field.grid, layout.unload.entry));
  }, 30_000);

  it('shuttles: out, sweep, refinery, charger – and never strands', SLOW, () => {
    const harvester = run(sim(), 4, (s) => s.state.trips === 3 && s.state.phase === 'charging');
    const { state } = harvester;
    expect(state.trips).toBe(3);
    expect(state.phase).toBe('charging');
    expect(ofType(harvester, 'stranded')).toEqual([]);
    expect(ofType(harvester, 'docked').every((e) => e.batteryJ > 0)).toBe(true);
    // What left the field ended up at the refinery.
    expect(state.deliveredKg + state.loadKg).toBeCloseTo(site.field.tonnes * 1000 - state.fieldRemainingKg, 6);
    expect(state.deliveredKg).toBeGreaterThan(0);
  });

  it('turns back at the return reserve, before the battery runs dry', SLOW, () => {
    const harvester = run(sim({ hopperKg: 5000 }), 2, (s) => s.state.phase === 'unloading');
    const [turn] = ofType(harvester, 'turnedBack');
    expect(turn.reason).toBe('reserve');
    expect(turn.batteryJ).toBeLessThanOrEqual(turn.reserveJ);
    run(harvester, 1, (s) => s.state.phase === 'charging');
    expect(harvester.state.phase).toBe('charging');
  });

  it('turns back with a full bin', SLOW, () => {
    const harvester = run(sim({ hopperKg: 100 }), 2, (s) => s.state.phase === 'unloading');
    expect(ofType(harvester, 'turnedBack')[0].reason).toBe('hopperFull');
    expect(harvester.state.loadKg).toBeCloseTo(100, 6);
  });

  it('needs more reserve with a loaded bin', () => {
    const harvester = sim();
    const empty = harvester.reserveAt(site.field, 0);
    expect(harvester.reserveAt(site.field, 900)).toBeGreaterThan(empty * 1.5);
  });

  it('stays home when the field is out of range', SLOW, () => {
    const harvester = run(sim({ batteryKWh: 0.2 }), 0.1);
    expect(harvester.state.phase).toBe('idle');
    expect(ofType(harvester, 'outOfRange')).toHaveLength(1);
    expect(harvester.state.trips).toBe(0);
  });

  it('resumes the sweep where the last trip stopped', SLOW, () => {
    const harvester = run(sim(), 2, (s) => s.state.trips === 2 && s.state.phase === 'sweeping');
    expect(harvester.state.sweepCursor).toBeGreaterThan(0);
    const [first, second] = ofType(harvester, 'departed');
    expect(second.trip).toBe(first.trip + 1);
  });
});
