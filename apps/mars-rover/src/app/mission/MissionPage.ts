import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { createMissionSite, findMission, layOre, type BuildOption, type Building, type MissionEvent } from '@mars-rover/sim';
import {
  findPath,
  nearestNode,
  oreNodeAt,
  planCoverage,
  type CoveragePlan,
  type OreDeposit,
  type WorldPoint,
} from '@mars-rover/terrain';
import { HudButton, HudMeter, HudPanel } from '@mars-rover/ui';
import { TerrainLabCanvas } from '../terrain-lab/TerrainLabCanvas';
import { MissionPlay } from './mission-play';

const kWh = (joules: number) => (joules / 3.6e6).toFixed(2);

/** How close (m) a tap has to be to a harvester to select it. */
const HARVESTER_TAP_M = 9;
/** How long the log keeps a line on screen. */
const LOG_LINES = 4;

/**
 * A playable mission (route `/mission/:missionId`). The page builds the same
 * site as the simulation worker – the map is deterministic – so it can draw
 * terrain and ore at once and plan route previews itself, while the worker
 * owns the clock.
 *
 * Touch-first orders: tap a harvester to select it (a small card shows above
 * it), then tap an ore field to harvest it or any other ground to drive
 * there. The A* search for that order replays on the map and fades out. A
 * selected harvester shows its meander and how far it got. Right click also
 * gives orders, for mouse users.
 */
@Component({
  selector: 'app-mission-page',
  imports: [TerrainLabCanvas, RouterLink, HudButton, HudMeter, HudPanel],
  templateUrl: './MissionPage.html',
  styleUrl: './MissionPage.css',
  providers: [MissionPlay],
})
export class MissionPage {
  readonly missionId = input.required<string>();

  protected readonly play = inject(MissionPlay);
  protected readonly mission = computed(() => findMission(this.missionId()));
  protected readonly site = computed(() => {
    const mission = this.mission();
    return mission ? createMissionSite(mission) : null;
  });
  /** Ore before the first snapshot: the same layout the worker starts from. */
  private readonly initialOre = computed(() => {
    const site = this.site();
    return site ? layOre(site) : null;
  });
  protected readonly oreCells = computed(() => {
    const cells = this.initialOre();
    if (!cells) return null;
    return { kg: this.play.state()?.oreKg ?? cells.kg, field: cells.field };
  });

  protected readonly selectedHarvesterId = signal<string | null>(null);
  protected readonly selectedHarvester = computed(
    () => this.play.state()?.harvesters.find((h) => h.id === this.selectedHarvesterId()) ?? null,
  );
  /** Where the selected harvester is on screen, for its card. */
  protected readonly cardAt = signal<{ x: number; y: number } | null>(null);
  protected readonly showSearch = signal(true);
  /** The search behind the last order; the canvas replays and fades it. */
  protected readonly search = signal<Int32Array | null>(null);
  protected readonly follow = signal(false);

  /** The camera starts between the base and the ore. */
  protected readonly frame = computed(() => {
    const site = this.site();
    if (!site) return null;
    const points = [site.terrain.base, ...site.ore];
    const center = { x: avg(points.map((p) => p.x)), z: avg(points.map((p) => p.z)) };
    return { center, radius: 300 };
  });

  /** Sweep plans per field, computed once: the same planner the simulation uses, so the same meander. */
  private readonly coverages = new Map<string, CoveragePlan | null>();
  private coverageOf(field: OreDeposit): CoveragePlan | null {
    const site = this.site();
    if (!site) return null;
    if (!this.coverages.has(field.id)) this.coverages.set(field.id, planCoverage(site.costmap, { center: field, radiusM: field.radiusM }));
    return this.coverages.get(field.id) ?? null;
  }

  /** The selected harvester's meander, and how far along it the field has been swept. */
  protected readonly harvesterSweep = computed(() => {
    const harvester = this.selectedHarvester();
    const field = this.site()?.ore.find((o) => o.id === harvester?.fieldId);
    const plan = field ? this.coverageOf(field) : null;
    return harvester && plan ? { path: plan.path, done: harvester.sweepCursor } : null;
  });

  /**
   * Buildings to draw: those standing plus those under construction. Compared by
   * id and status, so the models are not reloaded on every snapshot.
   */
  protected readonly baseView = computed(
    () => {
      const site = this.site();
      if (!site) return { buildings: [] as Building[], ghosts: [] as string[] };
      const states = this.play.state()?.buildings ?? site.mission.startBuildings.map((id) => ({ id, status: 'standing' }));
      const status = new Map(states.map((b) => [b.id, b.status]));
      return {
        buildings: site.layout.buildings.filter((b) => status.has(b.id)),
        ghosts: states.filter((b) => b.status === 'building').map((b) => b.id),
      };
    },
    { equal: (a, b) => a.buildings.length === b.buildings.length && a.ghosts.join() === b.ghosts.join() },
  );

  protected readonly buildLabels: Partial<Record<string, string>> = {
    solar: 'Solar field',
    battery: 'Battery storage',
    landingPad: 'Landing pad',
  };
  protected readonly buildIcons: Record<BuildOption['kind'], string> = { solar: 'solar_power', battery: 'battery_charging_full', landingPad: 'flight_land' };
  protected readonly buildHints: Record<BuildOption['kind'], string> = {
    solar: '+0.6 kW generation',
    battery: 'stores surplus, charges fast',
    landingPad: 'lets the lander bring another harvester',
  };

  /** Buildings under construction and a harvester in flight, for the progress readout. */
  protected readonly underway = computed(() => {
    const state = this.play.state();
    if (!state) return [];
    const jobs = state.buildings.filter((b) => b.status === 'building').map((b) => ({ label: this.buildLabels[b.kind] ?? b.kind, progress: b.progress }));
    const flight = state.harvesterOrder.inFlight;
    return flight === null ? jobs : [...jobs, { label: 'Harvester by lander', progress: flight }];
  });

  protected readonly goalShare = computed(() => {
    const state = this.play.state();
    return state ? Math.min(1, state.deliveredKg / state.goalKg) : 0;
  });

  protected readonly recentLog = computed(() => this.play.log().slice(0, LOG_LINES));

  protected readonly warps = [
    { warp: 0, label: 'Pause', icon: 'pause' },
    { warp: 30, label: '×30', icon: '' },
    { warp: 60, label: '×60', icon: '' },
    { warp: 120, label: '×120', icon: '' },
  ];

  constructor() {
    // A new mission (or the same one again) starts with nothing selected.
    effect(() => {
      this.missionId();
      this.selectedHarvesterId.set(null);
    });
  }

  protected start() {
    const mission = this.mission();
    if (mission) this.play.start(mission.id);
    this.selectedHarvesterId.set('harvester-1');
  }

  protected restart() {
    this.follow.set(false);
    this.search.set(null);
    this.start();
  }

  /**
   * A tap on the map: on a harvester it selects it (again: deselects);
   * with a harvester selected, anywhere else is an order.
   */
  protected tap(point: WorldPoint) {
    const state = this.play.state();
    if (!state) return;
    const harvester = state.harvesters.find((h) => Math.hypot(h.position.x - point.x, h.position.z - point.z) <= HARVESTER_TAP_M);
    if (harvester) {
      this.selectedHarvesterId.set(harvester.id);
      return;
    }
    this.order(point);
  }

  /** Harvest the field at `point`, or drive there. Also on right click. */
  protected order(point: WorldPoint) {
    const site = this.site();
    const harvester = this.selectedHarvester();
    if (!site || !harvester || this.play.state()?.outcome) return;
    const field = this.fieldAt(point);
    let target = point;
    if (field) {
      const plan = this.coverageOf(field);
      const cursor = harvester.fieldId === field.id ? harvester.sweepCursor : 0;
      target = plan?.path[cursor] ?? field;
      this.play.assign(harvester.id, field.id);
    } else {
      this.play.move(harvester.id, point);
    }
    const { grid } = site.costmap.field;
    const path = findPath(site.costmap, nearestNode(grid, harvester.position), nearestNode(grid, target), { recordExpanded: true });
    this.search.set(path?.expandedNodes ?? null);
  }

  /** The ore field under `point`: a cell of it, or close to its centre. */
  private fieldAt(point: WorldPoint): OreDeposit | null {
    const site = this.site();
    const cells = this.initialOre();
    if (!site || !cells) return null;
    const node = oreNodeAt(cells, point);
    const index = node >= 0 ? cells.field[node] : -1;
    if (index >= 0) return site.ore.find((o) => o.id === cells.fieldIds[index]) ?? null;
    return site.ore.find((o) => Math.hypot(o.x - point.x, o.z - point.z) <= o.radiusM * 0.6) ?? null;
  }

  /** 'harvester-2' → 'H2'. */
  protected readonly shortName = (id: string) => `H${id.split('-').pop()}`;

  protected readonly kW = (watts: number) => (watts / 1000).toFixed(1);

  protected readonly fieldName = (id: string | null) => (id ? `${id[0].toUpperCase()}${id.slice(1)} field` : '–');
  protected readonly kWh = kWh;
  protected readonly tonnes = (kg: number) => (kg / 1000).toFixed(1);
  protected readonly percent = (share: number) => `${(share * 100).toFixed(0)} %`;
  protected readonly clock = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return `T+${h}:${String(m).padStart(2, '0')}`;
  };
  protected readonly starList = [1, 2, 3];

  protected readonly phaseLabels: Record<string, string> = {
    charging: 'Charging',
    outbound: 'Driving to the field',
    sweeping: 'Harvesting',
    returning: 'Returning to the refinery',
    unloading: 'Tipping the bin',
    docking: 'Driving to the charger',
    queued: 'Waiting for the charger',
    parking: 'Parking',
    moving: 'Driving',
    idle: 'Waiting for orders',
    stranded: 'Stranded – battery empty',
  };

  /** Short status for the fleet chips. */
  protected readonly phaseShort: Record<string, string> = {
    charging: 'charging',
    outbound: 'driving',
    sweeping: 'harvesting',
    returning: 'returning',
    unloading: 'tipping',
    docking: 'driving',
    queued: 'waiting',
    parking: 'parking',
    moving: 'driving',
    idle: 'idle',
    stranded: 'stranded',
  };

  /** One log line; harvester events say which harvester once there is more than one. */
  protected describe(event: MissionEvent): string {
    const text = this.describeEvent(event);
    const many = (this.play.state()?.harvesters.length ?? 1) > 1;
    return many && 'harvesterId' in event && event.type !== 'harvesterArrived' ? `${this.shortName(event.harvesterId)} · ${text}` : text;
  }

  private describeEvent(event: MissionEvent): string {
    switch (event.type) {
      case 'harvesterOrdered':
        return `Harvester ordered (${event.cost} cr) – the lander is on its way`;
      case 'harvesterArrived':
        return `${this.shortName(event.harvesterId)} landed – waiting for orders`;
      case 'constructionStarted':
        return `${this.buildLabels[event.kind] ?? event.kind} ordered (${event.cost} cr)`;
      case 'built':
        return `${this.buildLabels[event.kind] ?? event.kind} online`;
      case 'assigned':
        return `Ordered to the ${this.fieldName(event.fieldId).toLowerCase()}`;
      case 'moving':
        return 'Driving to the picked point';
      case 'departed':
        return `Trip ${event.trip} to the ${this.fieldName(event.fieldId).toLowerCase()} (${kWh(event.plannedJ)} kWh)`;
      case 'sweepStarted':
        return 'Sweep started';
      case 'turnedBack':
        return {
          reserve: 'Return reserve reached – turning back',
          hopperFull: 'Bin full – turning back',
          layerDone: 'Layer swept – turning back',
          depleted: 'Field exhausted – turning back',
        }[event.reason];
      case 'unloaded':
        return `Unloaded ${(event.kg / 1000).toFixed(2)} t`;
      case 'docked':
        return `Docked with ${kWh(event.batteryJ)} kWh left`;
      case 'outOfRange':
        return `Field out of range: needs ${kWh(event.neededJ)} kWh`;
      case 'noSweep':
        return `No drivable lane in the ${this.fieldName(event.fieldId).toLowerCase()}`;
      case 'depleted':
        return `${this.fieldName(event.fieldId)} exhausted – pick the next one`;
      case 'stranded':
        return 'Battery empty – solar keeps only the electronics alive';
    }
  }
}

const avg = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;
