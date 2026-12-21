import { computeReturnField, nearestNode } from '@mars-rover/terrain';
import type { BuildingKind } from './base-layout';
import { ChargingBay, HarvesterSim, type HarvesterState, type SimEvent } from './harvester-sim';
import { oreRemaining, type OreCells, type ReturnField, type WorldPoint } from '@mars-rover/terrain';
import { layOre, type BuildOption, type MissionSite } from './missions';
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

/** Events of the mission: the harvesters' (tagged with which one) and the base's. */
export type MissionEvent =
  | (SimEvent & { readonly harvesterId: string })
  | ({ readonly t: number } & (
      | { readonly type: 'constructionStarted'; readonly buildingId: string; readonly kind: BuildingKind; readonly cost: number }
      | { readonly type: 'built'; readonly buildingId: string; readonly kind: BuildingKind }
      | { readonly type: 'harvesterOrdered'; readonly cost: number }
      | { readonly type: 'harvesterArrived'; readonly harvesterId: string }
    ));

export interface HarvesterOrderState {
  readonly cost: number;
  /** Landing pad standing, fewer harvesters than allowed, none on its way. */
  readonly possible: boolean;
  readonly affordable: boolean;
  /** Progress of a delivery under way (0–1), else null. */
  readonly inFlight: number | null;
}

/** A read-only snapshot for views. */
export interface MissionState {
  readonly t: number;
  readonly goalKg: number;
  readonly deliveredKg: number;
  readonly credits: number;
  readonly harvesters: readonly HarvesterState[];
  readonly power: PowerState;
  readonly fields: readonly FieldState[];
  /** Ore left per grid node, kg (a copy). */
  readonly oreKg: Float32Array;
  readonly buildings: readonly BuildingState[];
  readonly buildOptions: readonly BuildOptionState[];
  readonly harvesterOrder: HarvesterOrderState;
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
  readonly ore: OreCells;
  readonly power: PowerGrid;
  readonly events: MissionEvent[] = [];
  readonly bay = new ChargingBay();
  private readonly harvesters: HarvesterSim[] = [];
  private readonly returnField: ReturnField;
  /** Which harvester works which ore cell, shared by all harvesters. */
  private readonly claims = new Map<number, string>();
  private readonly standing = new Set<string>();
  private readonly constructions: Construction[] = [];
  private delivery: { readonly startS: number; readonly doneS: number } | null = null;
  private credits: number;
  private t = 0;
  private readonly seenEvents = new Map<string, number>();
  private outcome: MissionOutcome | null = null;

  constructor(readonly site: MissionSite) {
    const { costmap, layout, mission } = site;
    this.ore = layOre(site);
    for (const id of mission.startBuildings) this.standing.add(id);
    this.credits = mission.startCredits;
    this.power = new PowerGrid(mission.power);
    for (const building of layout.buildings) if (this.standing.has(building.id)) this.connect(building);
    this.returnField = computeReturnField(costmap, nearestNode(costmap.field.grid, layout.unload.entry));
    this.addHarvester();
  }

  private addHarvester(batteryShare = 1): HarvesterSim {
    const { costmap, layout, mission } = this.site;
    const harvester = new HarvesterSim({ costmap, dock: layout.dock, unload: layout.unload }, mission.harvester ?? {}, {
      id: `harvester-${this.harvesters.length + 1}`,
      returnField: this.returnField,
      ore: this.ore,
      power: this.power,
      bay: this.bay,
      claims: this.claims,
      park: layout.parking[this.harvesters.length],
      startS: this.t,
      batteryShare,
    });
    this.harvesters.push(harvester);
    return harvester;
  }

  get state(): MissionState {
    const harvesters = this.harvesters.map((h) => h.state);
    const t = this.outcome?.timeS ?? this.t;
    const order = this.site.mission.harvesterOrder;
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
      deliveredKg: harvesters.reduce((sum, h) => sum + h.deliveredKg, 0),
      credits: this.credits,
      harvesters,
      power: this.power.state,
      fields: this.site.ore.map((field) => ({ id: field.id, tonnes: field.tonnes, remainingKg: oreRemaining(this.ore, field.id) })),
      oreKg: this.ore.kg.slice(),
      buildings,
      buildOptions: mission.buildOptions.map((option) => ({
        kind: option.kind,
        cost: option.cost,
        buildS: option.buildS,
        plotFree: this.freePlot(option) !== null,
        affordable: this.credits >= option.cost,
      })),
      harvesterOrder: {
        cost: order.cost,
        possible: this.canOrderHarvester(),
        affordable: this.credits >= order.cost,
        inFlight: this.delivery ? Math.min(1, (t - this.delivery.startS) / (this.delivery.doneS - this.delivery.startS)) : null,
      },
      outcome: this.outcome,
    };
  }

  /** Sends a harvester to an ore field; ignored once the mission is over. */
  assign(harvesterId: string, fieldId: string): void {
    const field = this.site.ore.find((deposit) => deposit.id === fieldId);
    if (!field) throw new RangeError(`unknown ore field ${fieldId}`);
    const harvester = this.harvesters.find((h) => h.id === harvesterId);
    if (!harvester) throw new RangeError(`unknown harvester ${harvesterId}`);
    if (this.outcome) return;
    harvester.assign(field);
    this.collectHarvesterEvents();
  }

  /** Sends a harvester to a point, where it waits; it stops harvesting. */
  move(harvesterId: string, to: WorldPoint): void {
    const harvester = this.harvesters.find((h) => h.id === harvesterId);
    if (!harvester) throw new RangeError(`unknown harvester ${harvesterId}`);
    if (this.outcome) return;
    harvester.moveTo(to);
    this.collectHarvesterEvents();
  }

  /**
   * Orders one more harvester; the lander brings it to the landing pad.
   * @returns false without a landing pad, credits, or when the fleet is complete.
   */
  orderHarvester(): boolean {
    const { cost, deliveryS } = this.site.mission.harvesterOrder;
    if (!this.canOrderHarvester() || this.credits < cost || this.outcome) return false;
    this.credits -= cost;
    this.delivery = { startS: this.t, doneS: this.t + deliveryS };
    this.events.push({ t: this.t, type: 'harvesterOrdered', cost });
    return true;
  }

  private canOrderHarvester(): boolean {
    return this.standing.has('landing-pad') && !this.delivery && this.harvesters.length < this.site.mission.harvesterOrder.max;
  }

  /**
   * Orders a building of `kind` on the next free plot; it works once built.
   * @returns false if there is no free plot, not enough credits or the mission is over.
   */
  build(kind: BuildOption['kind']): boolean {
    const option = this.site.mission.buildOptions.find((o) => o.kind === kind);
    const plot = option ? this.freePlot(option) : null;
    if (!option || !plot || this.credits < option.cost || this.outcome) return false;
    const t = this.t;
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
    // In a fixed order, so the same commands always give the same mission.
    for (const harvester of this.harvesters) harvester.advance(dtS);
    this.power.end();
    this.t += dtS;
    this.finishConstructions(this.t);
    if (this.delivery && this.delivery.doneS <= this.t) {
      this.delivery = null;
      const harvester = this.addHarvester(this.site.mission.harvesterOrder.batteryShare ?? 1);
      this.events.push({ t: this.t, type: 'harvesterArrived', harvesterId: harvester.id });
    }
    this.collectHarvesterEvents();
  }

  /** Forwards the harvesters' new events in time order, pays for ore and checks the goal. */
  private collectHarvesterEvents(): void {
    const { goalKg, creditsPerKg } = this.site.mission;
    const fresh = this.harvesters
      .flatMap((h) => {
        const seen = this.seenEvents.get(h.id) ?? 0;
        this.seenEvents.set(h.id, h.events.length);
        return h.events.slice(seen).map((event) => ({ ...event, harvesterId: h.id }));
      })
      .sort((a, b) => a.t - b.t);
    const total = this.harvesters.reduce((sum, h) => sum + h.state.deliveredKg, 0);
    let delivered = total - fresh.reduce((sum, e) => sum + (e.type === 'unloaded' ? e.kg : 0), 0);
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
      this.connect(job);
      this.events.push({ t: job.doneS, type: 'built', buildingId: job.id, kind: job.kind });
    }
  }

  /** Plugs a working building into the base's power. */
  private connect({ id, kind }: { readonly id: string; readonly kind: BuildingKind }): void {
    if (kind === 'solar') this.power.addSolarField();
    else if (kind === 'battery') this.power.addStorage(id);
  }

  private freePlot(option: BuildOption): string | null {
    return option.plots.find((id) => !this.standing.has(id) && !this.constructions.some((c) => c.id === id)) ?? null;
  }

  private finish(result: MissionOutcome['result'], timeS: number, deliveredKg: number): void {
    const { parTimeS, parKWhPerTonne } = this.site.mission;
    const energyJ = this.harvesters.reduce((sum, h) => sum + h.state.energyUsedJ, 0);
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
