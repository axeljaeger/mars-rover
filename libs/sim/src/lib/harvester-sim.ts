import { z } from 'zod';
import {
  computeReturnField,
  driveEnergyJ,
  findPath,
  heightAt,
  inBounds,
  nearestNode,
  nodeToWorld,
  toCoord,
  toIndex,
  type Costmap,
  type OreDeposit,
  type ReturnField,
  type WorldPoint,
  addOreField,
  cellHasOre,
  createOreCells,
  FIELD_EMPTY_KG,
  harvestOrder,
  oreRemaining,
  takeFromCell,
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
    swathM: z.number().positive().default(4).describe('Width of the scraper blade: lanes inside a cell are at most this far apart'),
    digKJPerKg: z
      .number()
      .min(0)
      .default(0.7)
      .describe('Energy the blade and the elevating conveyor take per kg of ore picked up, on top of driving'),
    directTripShare: z
      .number()
      .min(0)
      .max(1)
      .default(0.5)
      .describe('After tipping, go straight back to the field if the battery still covers at least this share of a bin'),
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

/** Why a trip in the field ended. */
export type TripEnd =
  | 'hopperFull'
  | 'reserve'
  /** The cells with ore left are taken by other harvesters or cannot be reached. */
  | 'noCells'
  | 'depleted';

/** What happened, as data: the UI words and translates it. */
export type SimEvent = { readonly t: number } & (
  | { readonly type: 'assigned'; readonly fieldId: string }
  | { readonly type: 'moving'; readonly to: WorldPoint }
  /** The picked point cannot be reached: a cliff, a rock or a building. */
  | { readonly type: 'noRoute'; readonly to: WorldPoint }
  /** `direct`: straight from the refinery, without charging in between. */
  | { readonly type: 'departed'; readonly trip: number; readonly fieldId: string; readonly plannedJ: number; readonly cells: number; readonly direct: boolean }
  | { readonly type: 'sweepStarted' }
  | { readonly type: 'turnedBack'; readonly reason: TripEnd; readonly batteryJ: number; readonly reserveJ: number }
  | { readonly type: 'unloaded'; readonly kg: number }
  | { readonly type: 'docked'; readonly batteryJ: number }
  | { readonly type: 'outOfRange'; readonly neededJ: number }
  /** No cell of the field with ore left can be reached (or all are taken). */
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

/** The field a harvester works, and the order its cells are worked in. */
interface Job {
  readonly field: OreDeposit;
  readonly order: readonly number[];
}

/** Cells for the rest of a trip, as far as battery and bin allow. */
interface TripPlan {
  readonly legs: Leg[];
  readonly cells: number[];
  /** Ore the planned cells will put in the bin. */
  readonly kg: number;
  /** Driving energy the planned legs take. */
  readonly energyJ: number;
  /** Why the plan stops where it does. */
  readonly reason: TripEnd;
  /** With no cell planned for lack of energy: what the first cell would have needed. */
  readonly neededJ: number;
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
  /** Scrapes this cell while driving its lanes, `kgPerM` per metre so the cell is empty at the end. */
  readonly scrape?: { readonly node: number; readonly kgPerM: number };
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
  /** Ore cells (grid nodes) still to scrape on this trip, in order; the first may be under way. */
  readonly plannedCells: readonly number[];
  /** The cell it is scraping right now. */
  readonly cell: number | null;
  readonly lastTripEnd: TripEnd | null;
}

const EPS = 1e-6;

/**
 * One harvester shuttling between its charger, an ore field and the refinery.
 *
 * The loop: charge to full → reverse out of the bay → work the field cell by
 * cell, like a CNC raster (row by row from the corner nearest the refinery;
 * each cell is scraped in a few lanes until it is empty) until the bin is
 * full or the battery reaches the return reserve → drive to the refinery,
 * tip → straight back to the field if the battery still covers a good part
 * of a bin, else into the charging bay.
 *
 * A trip is planned ahead: the cells that fit the bin and the battery. Cells
 * are claimed, so harvesters on the same field work different cells.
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
  /** Which harvester works which cell (grid node); shared by harvesters on the same ore. */
  private readonly claims: Map<number, string>;
  /** Cells no route reaches. */
  private readonly unreachable = new Set<number>();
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
   * @param options.claims shared cell claims, so harvesters on one field work different cells.
   * @param options.park where it waits for orders. With one, it starts there (battery full) and parks
   *   whenever it runs out of work; without one it starts and waits in the charging bay.
   * @param options.startS simulation time it joins at (a harvester delivered mid-mission).
   * @param options.batteryShare charge it starts with, share of the battery (default full).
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
      claims?: Map<number, string>;
      park?: WorldPoint;
      startS?: number;
      batteryShare?: number;
    } = {},
  ) {
    this.spec = HarvesterSpecSchema.parse(spec);
    const { costmap, dock, unload, field } = site;
    this.capacityJ = this.spec.batteryKWh * 3.6e6;
    this.batteryJ = this.capacityJ * Math.min(1, Math.max(0, options.batteryShare ?? 1));
    this.id = options.id ?? 'harvester';
    this.t = options.startS ?? 0;
    this.ore = options.ore ?? createOreCells(costmap.field.grid);
    this.power = options.power ?? null;
    this.bay = options.bay ?? new ChargingBay();
    this.claims = options.claims ?? new Map();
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

  /**
   * Sends the harvester to work `field`. A trip under way is finished first:
   * the new job starts with the next departure. A harvester waiting at the
   * charger tops up its battery and leaves.
   */
  assign(field: OreDeposit): void {
    if (this.job?.field.id === field.id) return;
    if (!this.ore.fieldIds.includes(field.id)) addOreField(this.ore, field, { obstacles: this.site.costmap.obstacles });
    this.job = { field, order: harvestOrder(this.ore, field.id, this.site.unload.entry) };
    this.events.push({ t: this.t, type: 'assigned', fieldId: field.id });
    if (this.phase !== 'idle' && this.phase !== 'parking' && this.phase !== 'moving') return;
    if (this.inBay) this.phase = 'charging';
    // Enough battery for a good part of a bin: straight to work. Otherwise charge first.
    else if (!this.departIfWorthIt()) this.goToBay();
  }

  /**
   * Drives to `to` and waits there for orders; drops the current job. Not
   * while tipping at the refinery or stranded, and not to a point no route
   * leads to – then it carries on with what it was doing.
   * @returns false if the order was refused.
   */
  moveTo(to: WorldPoint): boolean {
    if (this.phase === 'unloading' || this.phase === 'stranded') return false;
    if (!this.connected(nearestNode(this.site.costmap.field.grid, to))) {
      this.events.push({ t: this.t, type: 'noRoute', to });
      return false;
    }
    const { dock } = this.site;
    this.job = null;
    this.releaseClaims();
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

  private claimedByOther(node: number): boolean {
    const owner = this.claims.get(node);
    return owner !== undefined && owner !== this.id;
  }

  private releaseClaims(): void {
    for (const [node, owner] of this.claims) if (owner === this.id) this.claims.delete(node);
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
      plannedCells: this.legs.flatMap((leg) => (leg.scrape ? [leg.scrape.node] : [])),
      cell: this.phase === 'sweeping' ? (this.legs[0]?.scrape?.node ?? null) : null,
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

  /** Leaves the bay (or wherever it waits) for the field with what the battery holds. */
  private depart(): void {
    const job = this.job;
    if (!job || this.remainingKg(job) <= FIELD_EMPTY_KG) return this.idle();
    const { prefix, from, prefixJ } = this.leaving();
    const plan = this.planTrip(job, from, this.batteryJ - prefixJ, this.loadKg, 'outbound');
    if (!plan.cells.length) {
      if (plan.reason === 'reserve') this.events.push({ t: this.t, type: 'outOfRange', neededJ: plan.neededJ + prefixJ });
      else if (plan.reason === 'noCells') this.events.push({ t: this.t, type: 'noSweep', fieldId: job.field.id });
      return this.idle();
    }
    this.startTrip(plan, prefix, false);
  }

  /**
   * Away from the charger (parked, or just tipped at the refinery): goes back
   * to the field if the battery covers `directTripShare` of a bin, or what is
   * left of the field if that is less.
   * @returns false if it is better to charge first.
   */
  private departIfWorthIt(prefix: Leg[] = [], fromRefinery = false): boolean {
    const job = this.job;
    if (!job || this.remainingKg(job) <= FIELD_EMPTY_KG) return false;
    const from = prefix.length ? prefix[prefix.length - 1].points[prefix[prefix.length - 1].points.length - 1] : this.position;
    const prefixJ = prefix.reduce((sum, leg) => sum + this.energyOf(leg.points, this.loadKg), 0);
    const plan = this.planTrip(job, from, this.batteryJ - prefixJ, this.loadKg, 'outbound');
    const worth = Math.min(this.spec.hopperKg * this.spec.directTripShare, this.freeOreKg(job));
    if (!plan.cells.length || plan.kg < worth - EPS) return false;
    this.startTrip(plan, prefix, fromRefinery);
    return true;
  }

  /** The way out of the bay, if it is in it. */
  private leaving(): { prefix: Leg[]; from: WorldPoint; prefixJ: number } {
    const { dock } = this.site;
    if (!this.inBay) return { prefix: [], from: this.position, prefixJ: 0 };
    return {
      prefix: [{ phase: 'outbound', points: [dock.at, dock.approach], speedMps: this.spec.driveSpeedMps / 2, reverse: true }],
      from: dock.approach,
      prefixJ: this.energyOf([dock.at, dock.approach], this.loadKg),
    };
  }

  private startTrip(plan: TripPlan, prefix: Leg[], direct: boolean): void {
    const job = this.job;
    if (!job) return;
    if (this.inBay) this.leaveBay();
    for (const node of plan.cells) this.claims.set(node, this.id);
    this.trips++;
    this.events.push({ t: this.t, type: 'departed', trip: this.trips, fieldId: job.field.id, plannedJ: plan.energyJ, cells: plan.cells.length, direct });
    this.setLegs([...prefix, ...plan.legs]);
  }

  /** Ore in cells nobody else has claimed and that can be reached. */
  private freeOreKg(job: Job): number {
    let kg = 0;
    for (const node of job.order) if (cellHasOre(this.ore, node) && !this.claimedByOther(node) && !this.unreachable.has(node)) kg += this.ore.kg[node];
    return kg;
  }

  /**
   * Plans cells from `from` in the job's order while the bin has room and the
   * battery covers the way there, the scraping and the way home from the
   * last cell. `firstPhase` is the phase of the drive to the first cell.
   */
  private planTrip(job: Job, from: WorldPoint, batteryJ: number, loadKg: number, firstPhase: DrivingPhase): TripPlan {
    const legs: Leg[] = [];
    const cells: number[] = [];
    let at = from;
    let load = loadKg;
    let spent = 0;
    let neededJ = 0;
    let blocked = false;
    let reason: TripEnd | null = null;
    for (const node of job.order) {
      if (load >= this.spec.hopperKg - EPS) {
        reason = 'hopperFull';
        break;
      }
      if (!cellHasOre(this.ore, node)) continue;
      if (this.claimedByOther(node) || this.unreachable.has(node)) {
        blocked = true;
        continue;
      }
      const lanes = this.lanes(node, at);
      const approach = this.approach(at, node, lanes[0]);
      if (!approach) {
        this.unreachable.add(node);
        blocked = true;
        continue;
      }
      const kg = Math.min(this.ore.kg[node], this.spec.hopperKg - load);
      const driveJ = this.energyOf(approach, load);
      const scrapeJ = this.energyOf(lanes, load + kg / 2) + kg * this.spec.digKJPerKg * 1000;
      const need = spent + driveJ + scrapeJ + this.reserveAt(lanes[lanes.length - 1], load + kg);
      if (need > batteryJ) {
        if (!cells.length) neededJ = need;
        reason = 'reserve';
        break;
      }
      legs.push(
        { phase: cells.length ? 'sweeping' : firstPhase, points: approach, speedMps: this.spec.driveSpeedMps },
        { phase: 'sweeping', points: lanes, speedMps: this.spec.sweepSpeedMps, scrape: { node, kgPerM: this.ore.kg[node] / pathLength(lanes) } },
      );
      cells.push(node);
      spent += driveJ + scrapeJ;
      load += kg;
      at = lanes[lanes.length - 1];
    }
    reason ??= load >= this.spec.hopperKg - EPS ? 'hopperFull' : blocked ? 'noCells' : 'depleted';
    return { legs, cells, kg: load - loadKg, energyJ: spent, reason, neededJ };
  }

  /**
   * Lanes that scrape one cell: parallel strips at most a blade width apart,
   * starting in the corner nearest `from`.
   */
  private lanes(node: number, from: WorldPoint): WorldPoint[] {
    const { grid } = this.ore;
    const { i, j } = toCoord(grid, node);
    const c = nodeToWorld(grid, i, j);
    const half = grid.cellSize / 2;
    const n = Math.max(1, Math.ceil(grid.cellSize / this.spec.swathM));
    const spacing = grid.cellSize / n;
    const reach = n === 1 ? half / 2 : half - spacing / 2;
    const sx = from.x < c.x ? -1 : 1;
    const sz = from.z < c.z ? -1 : 1;
    const points: WorldPoint[] = [];
    for (let k = 0; k < n; k++) {
      const z = c.z + sz * (-half + spacing * (k + 0.5)) * (n === 1 ? 0 : 1);
      const dir = k % 2 === 0 ? sx : -sx;
      points.push({ x: c.x + dir * reach, z }, { x: c.x - dir * reach, z });
    }
    return points;
  }

  /** The way from `from` to the first lane of `node`: straight to a neighbouring cell, else planned. `null` if there is none. */
  private approach(from: WorldPoint, node: number, start: WorldPoint): WorldPoint[] | null {
    const { costmap } = this.site;
    const { grid } = costmap.field;
    const a = toCoord(grid, nearestNode(grid, from));
    const b = toCoord(grid, node);
    if (Math.max(Math.abs(a.i - b.i), Math.abs(a.j - b.j)) <= 1) return [from, start];
    const path = findPath(costmap, nearestNode(grid, from), node, { turnPenalty: this.spec.turnPenalty });
    if (!path) return null;
    return [from, ...path.nodes.map((n) => nodeToWorld(grid, toCoord(grid, n).i, toCoord(grid, n).j)), start];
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

    if (leg.scrape) {
      this.pickUp(takeFromCell(this.ore, leg.scrape.node, Math.min(leg.scrape.kgPerM * step, this.spec.hopperKg - this.loadKg)));
      if (!this.checkBin()) return dtS - step / leg.speedMps;
    }
    if ((this.phase === 'outbound' || this.phase === 'sweeping') && this.batteryJ < this.reserveAt(this.position, this.loadKg)) {
      this.turnBack('reserve');
    }
    return dtS - step / leg.speedMps;
  }

  /** Ore into the bin; the elevator's energy comes out of the battery. */
  private pickUp(kg: number): void {
    const digJ = Math.min(this.batteryJ, kg * this.spec.digKJPerKg * 1000);
    this.loadKg += kg;
    this.batteryJ -= digJ;
    this.energyUsedJ += digJ;
  }

  /** After scraping: turns back with a full bin or an exhausted field. @returns false if it turned back. */
  private checkBin(): boolean {
    if (this.loadKg >= this.spec.hopperKg - EPS) this.turnBack('hopperFull');
    else if (this.job && this.remainingKg(this.job) <= FIELD_EMPTY_KG) this.turnBack('depleted');
    else return true;
    return false;
  }

  private finishLeg(leg: Leg): void {
    this.legs.shift();
    this.segment = 0;
    if (leg.intoBay) this.inBay = true;
    if (leg.scrape) {
      // Whatever rounding left in the cell goes in too.
      this.pickUp(takeFromCell(this.ore, leg.scrape.node, this.spec.hopperKg - this.loadKg));
      this.claims.delete(leg.scrape.node);
      if (!this.checkBin()) return;
    }
    const next = this.legs[0];
    if (!next) return this.arrive();
    if (next.phase === 'sweeping' && this.phase !== 'sweeping') this.events.push({ t: this.t, type: 'sweepStarted' });
    this.phase = next.phase;
  }

  private turnBack(reason: TripEnd): void {
    const { unload } = this.site;
    this.releaseClaims();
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
      // Planned cells done: more if bin and battery allow, else home.
      const plan = this.job ? this.planTrip(this.job, this.position, this.batteryJ, this.loadKg, 'sweeping') : null;
      if (plan?.cells.length) {
        for (const node of plan.cells) this.claims.set(node, this.id);
        this.setLegs(plan.legs);
      } else this.turnBack(plan?.reason ?? 'noCells');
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
      // Battery still good for a decent load: back to the field without charging.
      if (this.departIfWorthIt([{ phase: 'outbound', points: [unload.deck, unload.exit], speedMps: this.spec.driveSpeedMps / 2 }], true)) return dtS - used;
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
    this.releaseClaims();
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
    const path = findPath(costmap, this.startNode(a), nearestNode(grid, b), { turnPenalty: this.spec.turnPenalty });
    return (path?.nodes ?? []).map((n) => {
      const { i, j } = toCoord(grid, n);
      return nodeToWorld(grid, i, j);
    });
  }

  /** A route leads from `node` to the refinery – and, as the slope limits hold both ways, back. */
  private connected(node: number): boolean {
    return Number.isFinite(this.returnField.cost[node]);
  }

  /**
   * Node a route from `p` starts at: the nearest one that is connected. On the
   * refinery's ramp or in the bay the very nearest may lie under a building.
   */
  private startNode(p: WorldPoint): number {
    const { grid } = this.site.costmap.field;
    const nearest = nearestNode(grid, p);
    if (this.connected(nearest)) return nearest;
    const at = toCoord(grid, nearest);
    let best = nearest;
    let bestDistance = Infinity;
    for (let dj = -3; dj <= 3; dj++) {
      for (let di = -3; di <= 3; di++) {
        if (!inBounds(grid, at.i + di, at.j + dj)) continue;
        const node = toIndex(grid, at.i + di, at.j + dj);
        const w = nodeToWorld(grid, at.i + di, at.j + dj);
        const distance = Math.hypot(w.x - p.x, w.z - p.z);
        if (distance < bestDistance && this.connected(node)) {
          best = node;
          bestDistance = distance;
        }
      }
    }
    return best;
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

function pathLength(points: readonly WorldPoint[]): number {
  let total = 0;
  for (let k = 1; k < points.length; k++) total += Math.hypot(points[k].x - points[k - 1].x, points[k].z - points[k - 1].z);
  return total;
}
