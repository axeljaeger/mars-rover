import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { createMissionSite, findMission, layOre, MISSIONS, PowerSpecSchema, type BuildOption, type Building, type MissionEvent } from '@mars-rover/sim';
import { CLEAN_KG, findPath, harvestOrder, nearestNode, oreNodeAt, type OreDeposit, type WorldPoint } from '@mars-rover/terrain';
import { HudButton, HudMeter, HudPanel } from '@mars-rover/ui';
import { TerrainLabCanvas } from '../terrain-lab/TerrainLabCanvas';
import { MissionPlay } from './mission-play';

const kWh = (joules: number) => (joules / 3.6e6).toFixed(2);

/** How close (m) a tap has to be to a harvester to select it; on large maps, seen from farther away, this share of the map. */
const HARVESTER_TAP_M = 9;
const HARVESTER_TAP_SHARE = 0.02;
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
  protected readonly nextMission = computed(() => MISSIONS[MISSIONS.findIndex((m) => m.id === this.missionId()) + 1] ?? null);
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
  /** Closer to the top edge than this the card has no room above the harvester (it would cover the top bar) and moves beside it. */
  protected readonly cardRoomPx = 240;
  protected readonly showSearch = signal(true);
  /** The search behind the last order; the canvas replays and fades it. */
  protected readonly search = signal<Int32Array | null>(null);
  protected readonly follow = signal(false);

  /** The camera starts between the base and the ore. */
  protected readonly frame = computed(() => {
    const site = this.site();
    if (!site) return null;
    const points = [site.terrain.base, ...site.ore];
    const center = { x: middle(points.map((p) => p.x)), z: middle(points.map((p) => p.z)) };
    return { center, radius: site.terrain.params.sizeM * 0.94 };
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
  protected readonly buildHints = computed<Record<BuildOption['kind'], string>>(() => ({
    solar: `+${PowerSpecSchema.parse(this.mission()?.power ?? {}).solarKW} kW generation`,
    battery: 'stores surplus, charges fast',
    landingPad: 'lets the lander bring another harvester',
  }));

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

  /** Pause, play at the mission's own pace, or twice that. */
  protected readonly warps = computed(() => {
    const scale = this.site()?.mission.timeScale ?? 1;
    return [
      { warp: 0, label: 'Pause', icon: 'pause' },
      { warp: scale, label: 'Play', icon: 'play_arrow' },
      { warp: 2 * scale, label: 'Fast forward', icon: 'fast_forward' },
    ];
  });

  constructor() {
    // Another mission on the same page (the "next mission" link) starts at its briefing.
    effect(() => {
      this.missionId();
      this.play.stop();
      this.selectedHarvesterId.set(null);
      this.search.set(null);
      this.follow.set(false);
    });
  }

  protected start() {
    const mission = this.mission();
    if (mission) this.play.start(mission.id, mission.timeScale);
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
    const reach = Math.max(HARVESTER_TAP_M, (this.site()?.terrain.params.sizeM ?? 0) * HARVESTER_TAP_SHARE);
    const nearest = state.harvesters
      .map((h) => ({ id: h.id, distance: Math.hypot(h.position.x - point.x, h.position.z - point.z) }))
      .sort((a, b) => a.distance - b.distance)[0];
    if (nearest && nearest.distance <= reach) {
      this.selectedHarvesterId.set(nearest.id);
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
      target = this.firstCell(field) ?? field;
      this.play.assign(harvester.id, field.id);
    } else {
      this.play.move(harvester.id, point);
    }
    const { grid } = site.costmap.field;
    const path = findPath(site.costmap, nearestNode(grid, harvester.position), nearestNode(grid, target), { recordExpanded: true });
    this.search.set(path?.expandedNodes ?? null);
  }

  /** Where a harvester sent to `field` starts: the field's next cell with ore, in the simulation's CNC order. */
  private firstCell(field: OreDeposit): WorldPoint | null {
    const site = this.site();
    const cells = this.initialOre();
    const kg = this.oreCells()?.kg;
    if (!site || !cells || !kg) return null;
    const node = harvestOrder(cells, field.id, site.layout.unload.entry).find((n) => kg[n] >= CLEAN_KG);
    if (node === undefined) return null;
    const { grid } = site.costmap.field;
    return { x: grid.originX + (node % grid.cols) * grid.cellSize, z: grid.originZ + Math.floor(node / grid.cols) * grid.cellSize };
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
  /** Mission time as the player lives it: simulated seconds over the mission's time scale, m:ss. */
  protected readonly clock = (seconds: number) => {
    const real = Math.floor(seconds / (this.site()?.mission.timeScale ?? 1));
    return `${Math.floor(real / 60)}:${String(real % 60).padStart(2, '0')}`;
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
      case 'noRoute':
        return 'No way there – too steep or blocked';
      case 'departed':
        return `${event.direct ? 'Straight back' : `Trip ${event.trip}`} to the ${this.fieldName(event.fieldId).toLowerCase()}: ${event.cells} cells, ${kWh(event.plannedJ)} kWh`;
      case 'sweepStarted':
        return 'Scraping';
      case 'turnedBack':
        return {
          reserve: 'Return reserve reached – turning back',
          hopperFull: 'Bin full – turning back',
          noCells: 'No free cell left – turning back',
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

const middle = (values: readonly number[]) => (Math.min(...values) + Math.max(...values)) / 2;
