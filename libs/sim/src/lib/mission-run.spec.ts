import { planMission } from '@mars-rover/terrain';
import { describe, expect, it } from 'vitest';
import { MissionRun } from './mission-run';
import { createMissionSite, FIRST_SHIFT, findMission, type MissionSpec } from './missions';

const site = createMissionSite(FIRST_SHIFT);

const play = (run: MissionRun, hours: number, onIdle?: (run: MissionRun) => void) => {
  for (let s = 0; s < hours * 3600 && !run.state.outcome; s += 5) {
    run.advance(5);
    if (run.state.harvester.phase === 'idle') onIdle?.(run);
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

  it('waits at the charger until it gets a field', () => {
    const run = play(new MissionRun(site), 0.5);
    expect(run.state.harvester.phase).toBe('idle');
    expect(run.state.harvester.trips).toBe(0);
    expect(run.state.t).toBeGreaterThan(0);
  });

  it('can be won in about three simulated hours using both fields', () => {
    const run = new MissionRun(site);
    run.assign('north');
    play(run, 6, (r) => r.assign('east'));
    const { outcome, fields } = run.state;
    expect(outcome?.result).toBe('complete');
    expect(outcome!.deliveredKg).toBeGreaterThanOrEqual(FIRST_SHIFT.goalKg);
    expect(outcome!.timeS).toBeLessThan(3.5 * 3600);
    expect(outcome!.stars).toBe(3);
    expect(fields.find((f) => f.id === 'north')!.remainingKg).toBeCloseTo(0, 6);
    // The clock stops with the goal.
    const { t } = run.state;
    run.advance(600);
    expect(run.state.t).toBe(t);
  });

  it('switches fields after the trip under way', () => {
    const run = new MissionRun(site);
    run.assign('north');
    for (let s = 0; s < 3600 && !run.events.some((e) => e.type === 'departed'); s += 5) run.advance(5);
    run.assign('east');
    for (let s = 0; s < 3 * 3600 && run.events.filter((e) => e.type === 'departed').length < 2; s += 5) run.advance(5);
    const trips = run.events.filter((e) => e.type === 'departed');
    expect(trips[trips.length - 1]).toMatchObject({ fieldId: 'east' });
  });

  it('awards stars only for the pars met', () => {
    const strict: MissionSpec = { ...FIRST_SHIFT, parTimeS: 60, parKWhPerTonne: 0.01, goalKg: 500 };
    const run = new MissionRun({ ...site, mission: strict });
    run.assign('north');
    play(run, 2);
    expect(run.state.outcome).toMatchObject({ result: 'complete', stars: 1, timeStar: false, energyStar: false });
  });
});
