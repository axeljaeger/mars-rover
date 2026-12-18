import { computeReturnField, nearestNode } from '@mars-rover/terrain';
import { HarvesterSim, type HarvesterState, type OreStock, type SimEvent } from './harvester-sim';
import type { MissionSite } from './missions';

export interface MissionOutcome {
  readonly result: 'complete' | 'failed';
  /** Simulated time at the end. */
  readonly timeS: number;
  readonly deliveredKg: number;
  readonly energyKWhPerTonne: number;
  /** Finished within the par time. */
  readonly timeStar: boolean;
  /** Stayed within the par energy per tonne. */
  readonly energyStar: boolean;
  /** 0 when failed, else 1 + one per par met. */
  readonly stars: number;
}

export interface FieldState {
  readonly id: string;
  readonly tonnes: number;
  readonly remainingKg: number;
}

/** A read-only snapshot for views. */
export interface MissionState {
  readonly t: number;
  readonly goalKg: number;
  readonly deliveredKg: number;
  readonly harvester: HarvesterState;
  readonly fields: readonly FieldState[];
  readonly outcome: MissionOutcome | null;
}

/**
 * One play of a mission: the site, its harvester, the goal and the score.
 * Framework-free and deterministic like {@link HarvesterSim}: the page runs
 * it in a worker today, a server can run it tomorrow.
 *
 * The clock stops when the goal is met (the tipping that crossed it) or when
 * the harvester strands.
 */
export class MissionRun {
  readonly ore: OreStock = new Map();
  private readonly harvester: HarvesterSim;
  private outcome: MissionOutcome | null = null;

  constructor(readonly site: MissionSite) {
    const { costmap, layout } = site;
    for (const field of site.ore) this.ore.set(field.id, field.tonnes * 1000);
    const returnField = computeReturnField(costmap, nearestNode(costmap.field.grid, layout.unload.entry));
    this.harvester = new HarvesterSim({ costmap, dock: layout.dock, unload: layout.unload }, {}, { returnField, ore: this.ore });
  }

  get events(): readonly SimEvent[] {
    return this.harvester.events;
  }

  get state(): MissionState {
    const harvester = this.harvester.state;
    return {
      t: this.outcome?.timeS ?? harvester.t,
      goalKg: this.site.mission.goalKg,
      deliveredKg: harvester.deliveredKg,
      harvester,
      fields: this.site.ore.map((field) => ({ id: field.id, tonnes: field.tonnes, remainingKg: this.ore.get(field.id) ?? 0 })),
      outcome: this.outcome,
    };
  }

  /** Sends the harvester to an ore field; ignored once the mission is over. */
  assign(fieldId: string): void {
    const field = this.site.ore.find((deposit) => deposit.id === fieldId);
    if (!field) throw new RangeError(`unknown ore field ${fieldId}`);
    if (!this.outcome) this.harvester.assign(field);
  }

  advance(dtS: number): void {
    if (this.outcome) return;
    const seen = this.harvester.events.length;
    let delivered = this.harvester.state.deliveredKg;
    this.harvester.advance(dtS);
    const { energyUsedJ } = this.harvester.state;
    // Score at the tipping that crossed the goal, not at the end of this tick.
    for (const event of this.harvester.events.slice(seen)) {
      if (event.type === 'unloaded') {
        delivered += event.kg;
        if (delivered >= this.site.mission.goalKg) return this.finish('complete', event.t, delivered, energyUsedJ);
      }
      if (event.type === 'stranded') return this.finish('failed', event.t, delivered, energyUsedJ);
    }
  }

  private finish(result: MissionOutcome['result'], timeS: number, deliveredKg: number, energyJ: number): void {
    const { parTimeS, parKWhPerTonne } = this.site.mission;
    const energyKWhPerTonne = deliveredKg > 0 ? energyJ / 3.6e6 / (deliveredKg / 1000) : Infinity;
    const complete = result === 'complete';
    const timeStar = complete && timeS <= parTimeS;
    const energyStar = complete && energyKWhPerTonne <= parKWhPerTonne;
    this.outcome = {
      result,
      timeS,
      deliveredKg,
      energyKWhPerTonne,
      timeStar,
      energyStar,
      stars: complete ? 1 + Number(timeStar) + Number(energyStar) : 0,
    };
  }
}
