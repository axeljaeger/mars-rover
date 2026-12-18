import { computeReturnField, nearestNode } from '@mars-rover/terrain';
import type { BuildingKind } from './base-layout';
import { HarvesterSim, type HarvesterState, type OreStock, type SimEvent } from './harvester-sim';
import type { BuildOption, MissionSite } from './missions';
import { PowerGrid, type PowerState } from './power';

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

export interface BuildingState {
  readonly id: string;
  readonly kind: BuildingKind;
  /** `building`: ordered, not working yet. */
  readonly status: 'standing' | 'building';
  /** 0–1 for buildings under construction. */
  readonly progress: number;
}

export interface BuildOptionState {
  readonly kind: BuildOption['kind'];
  readonly cost: number;
  readonly buildS: number;
  /** A plot is still free. */
  readonly plotFree: boolean;
  readonly affordable: boolean;
}

/** Events of the mission on top of the harvester's. */
export type MissionEvent =
  | SimEvent
  | ({ readonly t: number } & (
      | { readonly type: 'constructionStarted'; readonly buildingId: string; readonly kind: BuildingKind; readonly cost: number }
      | { readonly type: 'built'; readonly buildingId: string; readonly kind: BuildingKind }
    ));

/** A read-only snapshot for views. */
export interface MissionState {
  readonly t: number;
  readonly goalKg: number;
  readonly deliveredKg: number;
  readonly credits: number;
  readonly harvester: HarvesterState;
  readonly power: PowerState;
  readonly fields: readonly FieldState[];
  readonly buildings: readonly BuildingState[];
  readonly buildOptions: readonly BuildOptionState[];
  readonly outcome: MissionOutcome | null;
}

/** Longest simulation step; power flows are settled once per step. */
const MAX_STEP_S = 5;

interface Construction {
  readonly id: string;
  readonly kind: BuildOption['kind'];
  readonly startS: number;
  readonly doneS: number;
}

/**
 * One play of a mission: the site, its harvester, the base's power, credits,
 * the goal and the score. Framework-free and deterministic like
 * {@link HarvesterSim}: the page runs it in a worker today, a server can run
 * it tomorrow.
 *
 * Commands: {@link assign} a field, {@link build} a solar field or battery
 * storage. The clock stops when the goal is met (the tipping that crossed it)
 * or when the harvester strands.
 */
export class MissionRun {
  readonly ore: OreStock = new Map();
  readonly power: PowerGrid;
  readonly events: MissionEvent[] = [];
  private readonly harvester: HarvesterSim;
  private readonly standing = new Set<string>();
  private readonly constructions: Construction[] = [];
  private credits: number;
  private seenHarvesterEvents = 0;
  private outcome: MissionOutcome | null = null;

  constructor(readonly site: MissionSite) {
    const { costmap, layout, mission } = site;
    for (const field of site.ore) this.ore.set(field.id, field.tonnes * 1000);
    for (const id of mission.startBuildings) this.standing.add(id);
    this.credits = mission.startCredits;
    this.power = new PowerGrid(mission.power);
    const returnField = computeReturnField(costmap, nearestNode(costmap.field.grid, layout.unload.entry));
    this.harvester = new HarvesterSim(
      { costmap, dock: layout.dock, unload: layout.unload },
      mission.harvester ?? {},
      { returnField, ore: this.ore, power: this.power },
    );
  }

  get state(): MissionState {
    const harvester = this.harvester.state;
    const t = this.outcome?.timeS ?? harvester.t;
    const { layout, mission } = this.site;
    const buildings = layout.buildings.flatMap((b): BuildingState[] => {
      if (this.standing.has(b.id)) return [{ id: b.id, kind: b.kind, status: 'standing', progress: 1 }];
      const job = this.constructions.find((c) => c.id === b.id);
      if (!job) return [];
      return [{ id: b.id, kind: b.kind, status: 'building', progress: Math.min(1, (t - job.startS) / (job.doneS - job.startS)) }];
    });
    return {
      t,
      goalKg: mission.goalKg,
      deliveredKg: harvester.deliveredKg,
      credits: this.credits,
      harvester,
      power: this.power.state,
      fields: this.site.ore.map((field) => ({ id: field.id, tonnes: field.tonnes, remainingKg: this.ore.get(field.id) ?? 0 })),
      buildings,
      buildOptions: mission.buildOptions.map((option) => ({
        kind: option.kind,
        cost: option.cost,
        buildS: option.buildS,
        plotFree: this.freePlot(option) !== null,
        affordable: this.credits >= option.cost,
      })),
      outcome: this.outcome,
    };
  }

  /** Sends the harvester to an ore field; ignored once the mission is over. */
  assign(fieldId: string): void {
    const field = this.site.ore.find((deposit) => deposit.id === fieldId);
    if (!field) throw new RangeError(`unknown ore field ${fieldId}`);
    if (this.outcome) return;
    this.harvester.assign(field);
    this.collectHarvesterEvents();
  }

  /**
   * Orders a building of `kind` on the next free plot; it works once built.
   * @returns false if there is no free plot, not enough credits or the mission is over.
   */
  build(kind: BuildOption['kind']): boolean {
    const option = this.site.mission.buildOptions.find((o) => o.kind === kind);
    const plot = option ? this.freePlot(option) : null;
    if (!option || !plot || this.credits < option.cost || this.outcome) return false;
    const t = this.harvester.state.t;
    this.credits -= option.cost;
    this.constructions.push({ id: plot, kind, startS: t, doneS: t + option.buildS });
    this.events.push({ t, type: 'constructionStarted', buildingId: plot, kind, cost: option.cost });
    return true;
  }

  advance(dtS: number): void {
    for (let left = dtS; left > 1e-9 && !this.outcome; left -= MAX_STEP_S) this.step(Math.min(MAX_STEP_S, left));
  }

  private step(dtS: number): void {
    this.power.begin(dtS);
    this.harvester.advance(dtS);
    this.power.end();
    this.finishConstructions(this.harvester.state.t);
    this.collectHarvesterEvents();
  }

  /** Forwards the harvester's new events, pays for ore and checks the goal. */
  private collectHarvesterEvents(): void {
    const { goalKg, creditsPerKg } = this.site.mission;
    const fresh = this.harvester.events.slice(this.seenHarvesterEvents);
    this.seenHarvesterEvents = this.harvester.events.length;
    let delivered = this.harvester.state.deliveredKg - fresh.reduce((sum, e) => sum + (e.type === 'unloaded' ? e.kg : 0), 0);
    for (const event of fresh) {
      this.events.push(event);
      if (event.type === 'unloaded') {
        delivered += event.kg;
        this.credits += event.kg * creditsPerKg;
        // Score at the tipping that crossed the goal, not at the end of this step.
        if (delivered >= goalKg) return this.finish('complete', event.t, delivered);
      }
      if (event.type === 'stranded') return this.finish('failed', event.t, delivered);
    }
  }

  private finishConstructions(t: number): void {
    for (const job of this.constructions.filter((c) => c.doneS <= t)) {
      this.constructions.splice(this.constructions.indexOf(job), 1);
      this.standing.add(job.id);
      if (job.kind === 'solar') this.power.addSolarField();
      else this.power.addStorage(job.id);
      this.events.push({ t: job.doneS, type: 'built', buildingId: job.id, kind: job.kind });
    }
  }

  private freePlot(option: BuildOption): string | null {
    return option.plots.find((id) => !this.standing.has(id) && !this.constructions.some((c) => c.id === id)) ?? null;
  }

  private finish(result: MissionOutcome['result'], timeS: number, deliveredKg: number): void {
    const { parTimeS, parKWhPerTonne } = this.site.mission;
    const energyJ = this.harvester.state.energyUsedJ;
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
