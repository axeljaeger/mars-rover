import { FIELD_EMPTY_KG, findPath, harvestOrder, nearestNode, planMission } from '@mars-rover/terrain';
import { describe, expect, it } from 'vitest';
import { MissionRun } from './mission-run';
import { createMissionSite, FIRST_SHIFT, findMission, type MissionSpec } from './missions';

const site = createMissionSite(FIRST_SHIFT);

const play = (run: MissionRun, hours: number, onIdle?: (run: MissionRun) => void) => {
  for (let s = 0; s < hours * 3600 && !run.state.outcome; s += 5) {
    run.advance(5);
    if (run.state.harvesters[0].phase === 'idle') onIdle?.(run);
  }
  return run;
};

describe('First shift', () => {
  it('is found by id', () => {
    expect(findMission('first-shift')).toBe(FIRST_SHIFT);
    expect(findMission('nope')).toBeNull();
  });

  it('puts the eastern field behind the ridge: closer than the northern one, but a longer drive', () => {
    const from = site.layout.dock.approach;
    const trip = (id: string) => {
      const field = site.ore.find((o) => o.id === id)!;
      const plan = planMission(site.costmap, from, { center: field, radiusM: field.radiusM })!;
      return { straight: Math.hypot(field.x - from.x, field.z - from.z), driven: plan.outbound.length };
    };
    const east = trip('east');
    const north = trip('north');
    expect(east.straight).toBeLessThan(north.straight);
    expect(east.driven).toBeGreaterThan(east.straight * 1.3);
    expect(east.driven).toBeGreaterThanOrEqual(north.driven);
  });

  it('never plans over the ridge, from wherever the harvester starts', () => {
    const { costmap, layout } = site;
    const { grid, heights } = costmap.field;
    const run = new MissionRun(site);
    const target = harvestOrder(run.ore, 'east', layout.unload.entry)[0];
    for (const from of [...layout.parking, layout.dock.approach, layout.unload.exit]) {
      const path = findPath(costmap, nearestNode(grid, from), target)!;
      expect(Math.max(...path.nodes.map((n) => heights[n]))).toBeLessThan(3);
    }
  });

  it('waits at its parking spot until it gets a field', () => {
    const run = play(new MissionRun(site), 0.5);
    expect(run.state.harvesters[0].phase).toBe('idle');
    expect(run.state.harvesters[0].trips).toBe(0);
    expect(run.state.t).toBeGreaterThan(0);
  });

  it('can be won with the ship alone, but slowly: charging is the bottleneck', () => {
    const run = new MissionRun(site);
    run.assign('harvester-1', 'north');
    play(run, 8, (r) => r.assign('harvester-1', 'east'));
    const { outcome, fields } = run.state;
    expect(outcome?.result).toBe('complete');
    expect(outcome!.deliveredKg).toBeGreaterThanOrEqual(FIRST_SHIFT.goalKg);
    expect(outcome!.timeS).toBeGreaterThan(FIRST_SHIFT.parTimeS);
    expect(outcome).toMatchObject({ stars: 2, timeStar: false, energyStar: true });
    expect(fields.find((f) => f.id === 'north')!.remainingKg).toBeLessThanOrEqual(FIELD_EMPTY_KG);
    // The battery lasts several trips: most go straight back from the refinery.
    const departed = run.events.filter((e) => e.type === 'departed');
    expect(departed.filter((e) => e.direct).length).toBeGreaterThan(departed.length / 2);
    expect(run.events.filter((e) => e.type === 'docked').length).toBeLessThan(departed.length / 2);
    // Ore paid for, credits kept.
    expect(run.state.credits).toBeCloseTo(outcome!.deliveredKg * FIRST_SHIFT.creditsPerKg);
    // The clock stops with the goal.
    const { t } = run.state;
    run.advance(600);
    expect(run.state.t).toBe(t);
  });

  it('beats the par time with solar fields and a second harvester', () => {
    const run = new MissionRun(site);
    run.assign('harvester-1', 'north');
    const orders: ('solar' | 'landingPad' | 'harvester')[] = ['solar', 'landingPad', 'harvester', 'solar'];
    for (let s = 0; s < 8 * 3600 && !run.state.outcome; s += 5) {
      run.advance(5);
      const { harvesters, fields } = run.state;
      for (const h of harvesters.filter((h) => h.phase === 'idle')) {
        const field = fields.find((f) => f.remainingKg > 0);
        if (field) run.assign(h.id, field.id);
      }
      if (orders.length && (orders[0] === 'harvester' ? run.orderHarvester() : run.build(orders[0]))) orders.shift();
    }
    const { outcome, power, harvesters } = run.state;
    expect(orders).toEqual([]);
    expect(outcome).toMatchObject({ result: 'complete', stars: 3 });
    expect(power.solarFields).toBe(2);
    expect(harvesters).toHaveLength(2);
    expect(harvesters.every((h) => h.deliveredKg > 0)).toBe(true);
    expect(run.events.filter((e) => e.type === 'harvesterArrived')).toHaveLength(1);
    // Both worked without charging after every trip.
    const direct = run.events.filter((e) => e.type === 'departed' && e.direct).map((e) => ('harvesterId' in e ? e.harvesterId : ''));
    expect(direct).toEqual(expect.arrayContaining(['harvester-1', 'harvester-2']));
  });

  it('rewards a battery storage: it keeps the midday surplus the solar fields would throw away', () => {
    const finish = (orders: ('solar' | 'battery')[]) => {
      const run = new MissionRun(site);
      run.assign('harvester-1', 'north');
      for (let s = 0; s < 6 * 3600 && !run.state.outcome; s += 5) {
        run.advance(5);
        if (run.state.harvesters[0].phase === 'idle') run.assign('harvester-1', 'east');
        if (orders.length && run.build(orders[0])) orders.shift();
      }
      return run.state;
    };
    const solar = finish(['solar', 'solar']);
    const stored = finish(['solar', 'solar', 'battery']);
    expect(stored.outcome!.timeS).toBeLessThan(solar.outcome!.timeS - 0.2 * 3600);
    expect(stored.power.curtailedJ).toBeLessThan(solar.power.curtailedJ);
    // Two solar fields alone miss the par, with the storage they make it.
    expect(solar.outcome!.timeStar).toBe(false);
    expect(stored.outcome!.timeStar).toBe(true);
  });

  it('flies in a harvester only with a landing pad, and parks it beside the pad', () => {
    const rich = new MissionRun({ ...site, mission: { ...FIRST_SHIFT, startCredits: 10_000 } });
    expect(rich.orderHarvester()).toBe(false);
    expect(rich.build('landingPad')).toBe(true);
    rich.advance(FIRST_SHIFT.buildOptions.find((o) => o.kind === 'landingPad')!.buildS + 5);
    expect(rich.state.harvesterOrder.possible).toBe(true);
    expect(rich.orderHarvester()).toBe(true);
    expect(rich.orderHarvester()).toBe(false);
    expect(rich.state.harvesterOrder.inFlight).toBe(0);
    rich.advance(FIRST_SHIFT.harvesterOrder.deliveryS + 5);
    const [, second] = rich.state.harvesters;
    expect(second).toMatchObject({ id: 'harvester-2', phase: 'idle', position: site.layout.parking[1] });
    // It comes nearly flat: no free battery.
    expect(second.batteryJ / second.capacityJ).toBeCloseTo(0.2);
    // The fleet is complete.
    expect(rich.state.harvesterOrder.possible).toBe(false);
  });

  it('lets only one harvester charge at a time', () => {
    // Small batteries, so both have to charge often.
    const harvester = { ...FIRST_SHIFT.harvester, batteryKWh: 0.6 };
    const rich = new MissionRun({ ...site, mission: { ...FIRST_SHIFT, startCredits: 10_000, harvester } });
    rich.build('landingPad');
    rich.advance(605);
    rich.orderHarvester();
    rich.advance(905);
    rich.assign('harvester-1', 'north');
    rich.assign('harvester-2', 'east');
    let both = false;
    let queued = false;
    for (let s = 0; s < 3 * 3600; s += 5) {
      rich.advance(5);
      const phases = rich.state.harvesters.map((h) => h.phase);
      if (phases.every((p) => p === 'charging')) both = true;
      if (phases.includes('queued')) queued = true;
    }
    expect(both).toBe(false);
    expect(queued).toBe(true);
  });

  it('builds only with credits and on free plots', () => {
    const run = new MissionRun(site);
    expect(run.build('solar')).toBe(false);
    expect(run.state.harvesters).toHaveLength(1);
    expect(run.state.buildOptions.find((o) => o.kind === 'solar')).toMatchObject({ affordable: false, plotFree: true });
    const rich = new MissionRun({ ...site, mission: { ...FIRST_SHIFT, startCredits: 10_000 } });
    expect(rich.build('solar')).toBe(true);
    expect(rich.build('solar')).toBe(true);
    expect(rich.build('solar')).toBe(false);
    expect(rich.state.credits).toBe(10_000 - 2 * 900);
    expect(rich.state.buildings.filter((b) => b.status === 'building')).toHaveLength(2);
    rich.advance(601);
    expect(rich.state.power.solarFields).toBe(2);
  });

  it('switches fields after the trip under way', () => {
    const run = new MissionRun(site);
    run.assign('harvester-1', 'north');
    for (let s = 0; s < 3600 && !run.events.some((e) => e.type === 'departed'); s += 5) run.advance(5);
    run.assign('harvester-1', 'east');
    for (let s = 0; s < 3 * 3600 && run.events.filter((e) => e.type === 'departed').length < 2; s += 5) run.advance(5);
    const trips = run.events.filter((e) => e.type === 'departed');
    expect(trips[trips.length - 1]).toMatchObject({ fieldId: 'east' });
  });

  it('drives a harvester to a picked point, where it waits', () => {
    const run = new MissionRun(site);
    run.assign('harvester-1', 'north');
    for (let s = 0; s < 3600 && run.state.harvesters[0].phase !== 'sweeping'; s += 5) run.advance(5);
    const target = { x: -60, z: 60 };
    run.move('harvester-1', target);
    play(run, 0.5);
    const [h] = run.state.harvesters;
    expect(h.phase).toBe('idle');
    expect(h.fieldId).toBeNull();
    expect(Math.hypot(h.position.x - target.x, h.position.z - target.z)).toBeLessThan(1);
    expect(run.events.some((e) => e.type === 'moving')).toBe(true);
  });

  it('scrapes ore cell by cell: the field thins out where the harvester has been', () => {
    const run = new MissionRun(site);
    const before = run.state.oreKg;
    run.assign('harvester-1', 'north');
    for (let s = 0; s < 3600 && run.state.harvesters[0].deliveredKg === 0; s += 5) run.advance(5);
    const after = run.state.oreKg;
    const touched = after.filter((kg, k) => kg < before[k] - 1).length;
    const rich = before.filter((kg) => kg > 0).length;
    expect(touched).toBeGreaterThan(0);
    expect(touched).toBeLessThan(rich);
    const taken = before.reduce((a, b) => a + b, 0) - after.reduce((a, b) => a + b, 0);
    expect(taken).toBeCloseTo(run.state.deliveredKg + run.state.harvesters[0].loadKg, 3);
  });

  it('awards stars only for the pars met', () => {
    const strict: MissionSpec = { ...FIRST_SHIFT, parTimeS: 60, parKWhPerTonne: 0.01, goalKg: 500 };
    const run = new MissionRun({ ...site, mission: strict });
    run.assign('harvester-1', 'north');
    play(run, 2);
    expect(run.state.outcome).toMatchObject({ result: 'complete', stars: 1, timeStar: false, energyStar: false });
  });
});
