import { z } from 'zod';
import {
  computeReturnField,
  driveEnergyJ,
  findPath,
  heightAt,
  nearestNode,
  nodeToWorld,
  planCoverage,
  toCoord,
  type Costmap,
  type CoveragePlan,
  type OreDeposit,
  type ReturnField,
  type WorldPoint,
  addOreField,
  createOreCells,
  FIELD_EMPTY_KG,
  oreRemaining,
  takeOre,
  type OreCells,
} from '@mars-rover/terrain';
import type { Dock, UnloadStation } from './base-layout';

/**
 * The harvester as the simulation sees it. Driving energy comes from the
 * traction battery only, and that is charged only at the ship. The small
 * solar panel on the vehicle keeps electronics and radio alive; it never
 * moves the wheels, so it does not appear here.
 */
export const HarvesterSpecSchema = z
  .object({
    batteryKWh: z.number().positive().default(1.5).describe('Usable traction battery'),
    chargeKW: z.number().positive().default(2.5).describe("Charging power of the ship's umbilical"),
    driveSpeedMps: z.number().positive().default(2.5),
    sweepSpeedMps: z.number().positive().default(1).describe('Speed while scraping'),
    hopperKg: z.number().positive().default(900).describe('Bin capacity'),
    swathM: z.number().positive().default(4).describe('Width of the scraper blade (= meander lane spacing)'),
    scrapeEfficiency: z.number().gt(0).max(1).default(0.9).describe('Share of the ore under the blade it actually picks up'),
    unloadS: z.number().min(0).default(40).describe('Time to tip the bin on the refinery deck'),
    reserveFactor: z
      .number()
      .min(1)
      .default(1.25)
      .describe('Safety margin on the energy the way home needs; turn back when the battery drops below it'),
    turnPenalty: z.number().min(0).default(40).describe('Turn penalty for planned routes (see findPath)'),
  })
  .meta({ id: 'HarvesterSpec' });

export type HarvesterSpec = z.output<typeof HarvesterSpecSchema>;

export type HarvesterPhase =
  | 'charging'
  | 'outbound'
  | 'sweeping'
  | 'returning'
  | 'unloading'
  | 'docking'
  /** At the charging bay's approach, waiting for another harvester to leave the bay. */
  | 'queued'
  /** Driving to the parking spot to wait for orders. */
  | 'parking'
  /** Driving to a point the player picked. */
  | 'moving'
  /** Waiting for orders: nothing assigned, field exhausted or out of range. */
  | 'idle'
  /** Traction battery empty away from the charger. */
  | 'stranded';

type DrivingPhase = 'outbound' | 'sweeping' | 'returning' | 'docking' | 'parking' | 'moving';

/** Why a sweep ended. */
export type TripEnd = 'hopperFull' | 'reserve' | 'layerDone' | 'depleted';

/** What happened, as data: the UI words and translates it. */
export type SimEvent = { readonly t: number } & (
  | { readonly type: 'assigned'; readonly fieldId: string }
  | { readonly type: 'moving'; readonly to: WorldPoint }
  | { readonly type: 'departed'; readonly trip: number; readonly fieldId: string; readonly plannedJ: number }
  | { readonly type: 'sweepStarted' }
  | { readonly type: 'turnedBack'; readonly reason: TripEnd; readonly batteryJ: number; readonly reserveJ: number }
  | { readonly type: 'unloaded'; readonly kg: number }
  | { readonly type: 'docked'; readonly batteryJ: number }
  | { readonly type: 'outOfRange'; readonly neededJ: number }
  /** The field has no drivable lane (or none reachable). */
  | { readonly type: 'noSweep'; readonly fieldId: string }
  | { readonly type: 'depleted'; readonly fieldId: string }
  | { readonly type: 'stranded' }
);

/** Everything the simulation needs to know about the world. */
export interface HarvestSite {
  /** Terrain cost model; buildings must already be obstacles in it. */
  readonly costmap: Costmap;
  readonly dock: Dock;
  readonly unload: UnloadStation;
  /** Field to work from the start; without one the harvester waits at the charger for {@link HarvesterSim.assign}. */
  readonly field?: OreDeposit;
}

/**
 * The ship has one charging bay. Harvesters claim it before they back in and
 * release it when they leave; whoever comes while it is taken queues at the
 * approach. Several harvesters share one bay object.
 */
export class ChargingBay {
  private occupant: string | null = null;

  get occupiedBy(): string | null {
    return this.occupant;
  }

  claim(id: string): boolean {
    if (this.occupant !== null && this.occupant !== id) return false;
    this.occupant = id;
    return true;
  }

  release(id: string): void {
    if (this.occupant === id) this.occupant = null;
  }
}

/** Where the charger gets its energy (see `PowerGrid`). */
export interface PowerSupply {
  /** Delivers up to `requestJ` now; returns what it could. */
  draw(requestJ: number): number;
}

/** The field a harvester works and where its sweep stands. */
interface Job {
  readonly field: OreDeposit;
  readonly coverage: CoveragePlan | null;
}

/** A piece of the trip driven at one speed. */
interface Leg {
  readonly phase: DrivingPhase;
  readonly points: readonly WorldPoint[];
  readonly speedMps: number;
  /** Driven backwards: the vehicle keeps facing the other way. */
  readonly reverse?: boolean;
  /** Backs into the charging bay (the bay has been claimed). */
  readonly intoBay?: boolean;
  /** Scraping ore along the way; `coverageStart` is the index of `points[0]` in the sweep. */
  readonly coverageStart?: number;
  /** The job the sweep belongs to; it may have been reassigned since. */
  readonly job?: Job;
}

/** A read-only snapshot for views. */
export interface HarvesterState {
  readonly id: string;
  readonly t: number;
  readonly phase: HarvesterPhase;
  readonly position: WorldPoint;
  /** Direction the vehicle faces, radians from +x towards +z. */
  readonly heading: number;
  readonly batteryJ: number;
  readonly capacityJ: number;
  /** Energy needed to get home from here with the current load, margin included. */
  readonly reserveJ: number;
  readonly loadKg: number;
  readonly hopperKg: number;
  /** Assigned ore field, if any. */
  readonly fieldId: string | null;
  readonly fieldRemainingKg: number;
  /** Driving energy drawn from the battery so far. */
  readonly energyUsedJ: number;
  /** Energy taken in at the charger so far. */
  readonly chargedJ: number;
  readonly deliveredKg: number;
  readonly trips: number;
  /** Rest of the current trip, for drawing. */
  readonly routeAhead: readonly WorldPoint[];
  /** Index of the next sweep point; the next trip resumes there. */
  readonly sweepCursor: number;
  readonly lastTripEnd: TripEnd | null;
}

const EPS = 1e-6;

/**
 * One harvester shuttling between its charger, an ore field and the refinery.
 *
 * The loop: charge to full → reverse out of the bay → drive to where the last
 * sweep stopped → sweep the meander until the bin is full, the layer is done
 * or the battery reaches the return reserve → drive to the refinery, tip →
 * back into the charging bay.
 *
 * The reserve is read from a {@link ReturnField}: one Dijkstra from the
 * refinery gives the energy home from every node, so the check at each step
 * costs nothing. It is scaled by the current mass (a full bin makes the
 * climb out of the crater dearer) and by `reserveFactor`.
 *
 * Deterministic and framework-free: same site, same spec, same `advance()`
 * calls → same state. It can run in the browser now and on the server later.
 */
export class HarvesterSim {
  readonly spec: HarvesterSpec;
  readonly returnField: ReturnField;
  readonly ore: OreCells;
  readonly events: SimEvent[] = [];

  readonly id: string;
  private t: number;
  private phase: HarvesterPhase = 'charging';
  private inBay = false;
  private readonly bay: ChargingBay;
  private readonly park: WorldPoint | null;
  private position: WorldPoint;
  private heading: number;
  private batteryJ: number;
  private readonly capacityJ: number;
  private loadKg = 0;
  private deliveredKg = 0;
  private energyUsedJ = 0;
  private chargedJ = 0;
  private readonly power: PowerSupply | null;
  private trips = 0;
  private job: Job | null = null;
  private readonly coverages = new Map<string, CoveragePlan | null>();
  /** Where each field's sweep stopped; the next trip there resumes at that point. */
  private readonly cursors: Map<string, number>;
  private lastTripEnd: TripEnd | null = null;
  private unloadLeftS = 0;
  /** Energy from the refinery exit into the charging bay, empty. */
  private readonly homeLegJ: number;

  private legs: Leg[] = [];
  /** Current segment within `legs[0]`: from `points[segment]` to `points[segment + 1]`. */
  private segment = 0;

  /**
   * @param options.returnField precomputed {@link computeReturnField} to the refinery entry;
   *   computing it takes about a second on a full map, so sims on the same site can share one.
   * @param options.ore shared ore stock; fields missing from it start full.
   * @param options.power where charging energy comes from; without one the charger always delivers `chargeKW`.
   * @param options.bay shared charging bay; several harvesters take turns in it.
   * @param options.cursors shared sweep progress per field, so a second harvester carries on where the first got to.
   * @param options.park where it waits for orders. With one, it starts there (battery full) and parks
   *   whenever it runs out of work; without one it starts and waits in the charging bay.
   * @param options.startS simulation time it joins at (a harvester delivered mid-mission).
   */
  constructor(
    readonly site: HarvestSite,
    spec: z.input<typeof HarvesterSpecSchema> = {},
    options: {
      id?: string;
      returnField?: ReturnField;
      ore?: OreCells;
      power?: PowerSupply;
      bay?: ChargingBay;
      cursors?: Map<string, number>;
      park?: WorldPoint;
      startS?: number;
    } = {},
  ) {
    this.spec = HarvesterSpecSchema.parse(spec);
    const { costmap, dock, unload, field } = site;
    this.capacityJ = this.spec.batteryKWh * 3.6e6;
    this.batteryJ = this.capacityJ;
    this.id = options.id ?? 'harvester';
    this.t = options.startS ?? 0;
    this.ore = options.ore ?? createOreCells(costmap.field.grid);
    this.power = options.power ?? null;
    this.bay = options.bay ?? new ChargingBay();
    this.cursors = options.cursors ?? new Map();
    this.park = options.park ?? null;
    this.position = this.park ?? dock.at;
    this.heading = Math.atan2(dock.at.z - dock.approach.z, dock.at.x - dock.approach.x);
    if (!this.park) this.inBay = this.bay.claim(this.id);
    this.phase = this.park ? 'idle' : 'charging';
    this.returnField = options.returnField ?? computeReturnField(costmap, nearestNode(costmap.field.grid, unload.entry));
    this.homeLegJ = this.energyOf([unload.deck, unload.exit, ...this.route(unload.exit, dock.approach), dock.at], 0);
    if (field) this.assign(field);
    else this.phase = 'idle';
  }

  /** Sweep plan of the assigned field; `null` without a job or if nothing there is drivable. */
  get coverage(): CoveragePlan | null {
    return this.job?.coverage ?? null;
  }

  /**
   * Sends the harvester to work `field`. A trip under way is finished first:
   * the new job starts with the next departure. A harvester waiting at the
   * charger tops up its battery and leaves.
   */
  assign(field: OreDeposit): void {
    if (this.job?.field.id === field.id) return;
    if (!this.coverages.has(field.id)) {
      this.coverages.set(field.id, planCoverage(this.site.costmap, { center: field, radiusM: field.radiusM }, { swathM: this.spec.swathM }));
    }
    if (!this.ore.fieldIds.includes(field.id)) addOreField(this.ore, field, { obstacles: this.site.costmap.obstacles });
    this.job = { field, coverage: this.coverages.get(field.id) ?? null };
    this.events.push({ t: this.t, type: 'assigned', fieldId: field.id });
    if (this.phase !== 'idle' && this.phase !== 'parking' && this.phase !== 'moving') return;
    if (this.inBay) this.phase = 'charging';
    // Parked with a full battery: straight to work. Otherwise charge first.
    else if (this.batteryJ >= this.capacityJ - EPS) this.depart();
    else this.goToBay();
  }

  /**
   * Drives to `to` and waits there for orders; drops the current job. Not
   * while tipping at the refinery or stranded.
   * @returns false if the order was refused.
   */
  moveTo(to: WorldPoint): boolean {
    if (this.phase === 'unloading' || this.phase === 'stranded') return false;
    const { dock } = this.site;
    this.job = null;
    const backOut = this.inBay;
    if (backOut) this.leaveBay();
    const from = backOut ? dock.approach : this.position;
    this.events.push({ t: this.t, type: 'moving', to });
    this.setLegs([
      ...(backOut ? [{ phase: 'moving', points: [dock.at, dock.approach], speedMps: this.spec.driveSpeedMps / 2, reverse: true } as const] : []),
      { phase: 'moving', points: [from, ...this.route(from, to), to], speedMps: this.spec.driveSpeedMps },
    ]);
    if (!this.legs.length) this.phase = 'idle';
    return true;
  }

  /** Drives to the charging bay's approach; there it backs in or queues. */
  private goToBay(): void {
    const { dock } = this.site;
    this.setLegs([{ phase: 'docking', points: [this.position, ...this.route(this.position, dock.approach), dock.approach], speedMps: this.spec.driveSpeedMps }]);
    if (!this.legs.length) this.enterBay();
  }

  /** At the approach: back in if the bay is free, else wait. */
  private enterBay(): void {
    const { dock } = this.site;
    if (!this.bay.claim(this.id)) {
      this.phase = 'queued';
      return;
    }
    this.setLegs([{ phase: 'docking', points: [dock.approach, dock.at], speedMps: this.spec.driveSpeedMps / 2, intoBay: true }]);
  }

  private leaveBay(): void {
    this.inBay = false;
    this.bay.release(this.id);
  }

  private remainingKg(job: Job | null | undefined): number {
    return job ? oreRemaining(this.ore, job.field.id) : 0;
  }

  private cursorOf(job: Job | null | undefined): number {
    return job ? (this.cursors.get(job.field.id) ?? 0) : 0;
  }

  get state(): HarvesterState {
    return {
      id: this.id,
      t: this.t,
      phase: this.phase,
      position: this.position,
      heading: this.heading,
      batteryJ: this.batteryJ,
      capacityJ: this.capacityJ,
      reserveJ: this.reserveAt(this.position, this.loadKg),
      loadKg: this.loadKg,
      hopperKg: this.spec.hopperKg,
      fieldId: this.job?.field.id ?? null,
      fieldRemainingKg: this.remainingKg(this.job),
      energyUsedJ: this.energyUsedJ,
      chargedJ: this.chargedJ,
      deliveredKg: this.deliveredKg,
      trips: this.trips,
      routeAhead: this.routeAhead(),
      sweepCursor: this.cursorOf(this.job),
      lastTripEnd: this.lastTripEnd,
    };
  }

  /**
   * Energy (J) the way home needs from `p` with `loadKg` on board, margin included:
   * to the refinery (loaded), then empty into the charging bay.
   */
  reserveAt(p: WorldPoint, loadKg: number): number {
    const node = nearestNode(this.site.costmap.field.grid, p);
    const massKg = this.site.costmap.vehicle.massKg;
    const toRefinery = this.returnField.energyJ[node] * ((massKg + loadKg) / massKg);
    return (toRefinery + this.homeLegJ) * this.spec.reserveFactor;
  }

  /** Runs the simulation forward by `dtS` seconds. */
  advance(dtS: number): void {
    let left = dtS;
    // Every pass either uses up time or changes the phase/leg, so the loop ends.
    for (let guard = 0; left > EPS && guard < 10000; guard++) {
      switch (this.phase) {
        case 'charging':
          left = this.charge(left);
          break;
        case 'unloading':
          left = this.tip(left);
          break;
        case 'queued':
          if (this.bay.occupiedBy === null) {
            this.enterBay();
            break;
          }
          this.t += left;
          left = 0;
          break;
        case 'idle':
        case 'stranded':
          this.t += left;
          left = 0;
          break;
        default:
          left = this.drive(left);
      }
    }
  }

  /**
   * Charges at up to `chargeKW` (the umbilical's limit). With a power supply
   * the base may deliver less; then the whole step is spent charging.
   */
  private charge(dtS: number): number {
    const rateW = this.spec.chargeKW * 1000;
    const missingJ = this.capacityJ - this.batteryJ;
    const wanted = Math.min(missingJ, rateW * dtS);
    const got = this.power ? this.power.draw(wanted) : wanted;
    this.batteryJ = Math.min(this.capacityJ, this.batteryJ + got);
    this.chargedJ += got;
    const full = this.batteryJ >= this.capacityJ - EPS;
    // Topped up within the step at the umbilical's full rate: the rest of the step is free for driving.
    const used = full && got >= wanted - EPS ? Math.min(dtS, got / rateW) : dtS;
    this.t += used;
    if (full) this.depart();
    return dtS - used;
  }

  private depart(): void {
    const { dock } = this.site;
    const job = this.job;
    if (!job || this.remainingKg(job) <= FIELD_EMPTY_KG) return this.idle();
    const coverage = job.coverage;
    if (!coverage) {
      this.events.push({ t: this.t, type: 'noSweep', fieldId: job.field.id });
      return this.idle();
    }
    const cursor = this.cursorOf(job);
    const entry = coverage.path[cursor];
    const from = this.inBay ? dock.approach : this.position;
    const outbound = [from, ...this.route(from, entry), entry];
    const plannedJ = (this.inBay ? this.energyOf([dock.at, dock.approach], 0) : 0) + this.energyOf(outbound, 0);
    const neededJ = plannedJ + this.reserveAt(entry, 0);
    if (neededJ > this.capacityJ) {
      this.events.push({ t: this.t, type: 'outOfRange', neededJ });
      return this.idle();
    }
    const backOut = this.inBay;
    if (backOut) this.leaveBay();
    this.trips++;
    this.events.push({ t: this.t, type: 'departed', trip: this.trips, fieldId: job.field.id, plannedJ });
    const sweep = { phase: 'sweeping', speedMps: this.spec.sweepSpeedMps, job } as const;
    const { path } = coverage;
    this.setLegs([
      ...(backOut ? [{ phase: 'outbound', points: [dock.at, dock.approach], speedMps: this.spec.driveSpeedMps / 2, reverse: true } as const] : []),
      { phase: 'outbound', points: outbound, speedMps: this.spec.driveSpeedMps },
      { ...sweep, points: path.slice(cursor), coverageStart: cursor },
      // Swept to the end of the meander: the next layer starts at its beginning.
      ...(cursor > 0
        ? [
            { ...sweep, points: [path[path.length - 1], ...this.route(path[path.length - 1], path[0]), path[0]] },
            { ...sweep, points: path, coverageStart: 0 },
          ]
        : []),
    ]);
  }

  /** Drives along the current leg for at most `dtS` seconds. */
  private drive(dtS: number): number {
    const leg = this.legs[0];
    if (!leg) {
      this.arrive();
      return dtS;
    }
    if (this.segment >= leg.points.length - 1) {
      this.finishLeg(leg);
      return dtS;
    }
    const target = leg.points[this.segment + 1];
    const dx = target.x - this.position.x;
    const dz = target.z - this.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < EPS) {
      this.segment++;
      return dtS;
    }
    const step = Math.min(distance, leg.speedMps * dtS);
    const to = step >= distance ? target : { x: this.position.x + (dx * step) / distance, z: this.position.z + (dz * step) / distance };

    const energy = this.energyOf([this.position, to], this.loadKg);
    if (energy > this.batteryJ) {
      this.batteryJ = 0;
      this.phase = 'stranded';
      this.events.push({ t: this.t, type: 'stranded' });
      return dtS;
    }
    this.batteryJ -= energy;
    this.energyUsedJ += energy;
    this.heading = leg.reverse ? Math.atan2(-dz, -dx) : Math.atan2(dz, dx);
    this.position = to;
    this.t += step / leg.speedMps;
    if (step >= distance) this.segment++;

    if (leg.coverageStart !== undefined && leg.job) {
      const id = leg.job.field.id;
      this.cursors.set(id, leg.coverageStart + this.segment);
      this.loadKg += takeOre(this.ore, id, to, step, {
        swathM: this.spec.swathM,
        efficiency: this.spec.scrapeEfficiency,
        maxKg: this.spec.hopperKg - this.loadKg,
      });
      if (this.remainingKg(leg.job) <= FIELD_EMPTY_KG) this.turnBack('depleted');
      else if (this.loadKg >= this.spec.hopperKg - EPS) this.turnBack('hopperFull');
    }
    if ((this.phase === 'outbound' || this.phase === 'sweeping') && this.batteryJ < this.reserveAt(this.position, this.loadKg)) {
      this.turnBack('reserve');
    }
    return dtS - step / leg.speedMps;
  }

  private finishLeg(leg: Leg): void {
    this.legs.shift();
    this.segment = 0;
    if (leg.intoBay) this.inBay = true;
    if (leg.coverageStart !== undefined && leg.job && leg.points.length + leg.coverageStart >= (leg.job.coverage?.path.length ?? 0)) {
      this.cursors.set(leg.job.field.id, 0);
    }
    const next = this.legs[0];
    if (!next) return this.arrive();
    if (next.phase === 'sweeping' && this.phase !== 'sweeping') this.events.push({ t: this.t, type: 'sweepStarted' });
    this.phase = next.phase;
  }

  private turnBack(reason: TripEnd): void {
    const { unload } = this.site;
    this.lastTripEnd = reason;
    this.events.push({ t: this.t, type: 'turnedBack', reason, batteryJ: this.batteryJ, reserveJ: this.reserveAt(this.position, this.loadKg) });
    this.setLegs([
      { phase: 'returning', points: [this.position, ...this.route(this.position, unload.entry), unload.entry], speedMps: this.spec.driveSpeedMps },
      { phase: 'returning', points: [unload.entry, unload.deck], speedMps: this.spec.driveSpeedMps / 2 },
    ]);
  }

  private arrive(): void {
    if (this.phase === 'returning') {
      this.phase = 'unloading';
      this.unloadLeftS = this.spec.unloadS;
    } else if (this.phase === 'docking' && !this.inBay) {
      this.enterBay();
    } else if (this.phase === 'docking') {
      this.phase = 'charging';
      this.events.push({ t: this.t, type: 'docked', batteryJ: this.batteryJ });
    } else if (this.phase === 'parking' || this.phase === 'moving') {
      this.phase = 'idle';
    } else if (this.phase === 'outbound' || this.phase === 'sweeping') {
      this.turnBack('layerDone');
    }
  }

  private tip(dtS: number): number {
    const used = Math.min(dtS, this.unloadLeftS);
    this.unloadLeftS -= used;
    this.t += used;
    if (this.unloadLeftS <= EPS) {
      const { dock, unload } = this.site;
      this.events.push({ t: this.t, type: 'unloaded', kg: this.loadKg });
      this.deliveredKg += this.loadKg;
      this.loadKg = 0;
      if (this.job && this.remainingKg(this.job) <= FIELD_EMPTY_KG) this.events.push({ t: this.t, type: 'depleted', fieldId: this.job.field.id });
      this.setLegs([
        { phase: 'docking', points: [unload.deck, unload.exit], speedMps: this.spec.driveSpeedMps / 2 },
        // At the approach it backs into the bay, or queues if another harvester is charging.
        { phase: 'docking', points: [unload.exit, ...this.route(unload.exit, dock.approach), dock.approach], speedMps: this.spec.driveSpeedMps },
      ]);
    }
    return dtS - used;
  }

  /** Out of work: wait for orders – at the parking spot if there is one, so the bay stays free. */
  private idle(): void {
    this.legs = [];
    this.phase = 'idle';
    if (!this.park || !this.inBay) return;
    const { dock } = this.site;
    this.leaveBay();
    this.setLegs([
      { phase: 'parking', points: [dock.at, dock.approach], speedMps: this.spec.driveSpeedMps / 2, reverse: true },
      { phase: 'parking', points: [dock.approach, ...this.route(dock.approach, this.park), this.park], speedMps: this.spec.driveSpeedMps },
    ]);
  }

  private setLegs(legs: Leg[]): void {
    this.legs = legs.filter((leg) => leg.points.length >= 2);
    this.segment = 0;
    if (this.legs[0]) this.phase = this.legs[0].phase;
  }

  /** Inner points of the planned route from `a` to `b` (A* with turn penalty); empty if there is none. */
  private route(a: WorldPoint, b: WorldPoint): WorldPoint[] {
    const { costmap } = this.site;
    const { grid } = costmap.field;
    const path = findPath(costmap, nearestNode(grid, a), nearestNode(grid, b), { turnPenalty: this.spec.turnPenalty });
    return (path?.nodes ?? []).map((n) => {
      const { i, j } = toCoord(grid, n);
      return nodeToWorld(grid, i, j);
    });
  }

  /** Driving energy along a polyline with `loadKg` on board. */
  private energyOf(points: readonly WorldPoint[], loadKg: number): number {
    const { field, vehicle } = this.site.costmap;
    const loaded = { ...vehicle, massKg: vehicle.massKg + loadKg };
    let total = 0;
    for (let k = 1; k < points.length; k++) {
      const a = points[k - 1];
      const b = points[k];
      const rise = heightAt(field, b) - heightAt(field, a);
      total += driveEnergyJ(loaded, Math.hypot(b.x - a.x, b.z - a.z, rise), rise);
    }
    return total;
  }

  private routeAhead(): WorldPoint[] {
    const [first, ...rest] = this.legs;
    if (!first) return [];
    return [this.position, ...first.points.slice(this.segment + 1), ...rest.flatMap((leg) => leg.points.slice(1))];
  }
}
