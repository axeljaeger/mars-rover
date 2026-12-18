import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { createMissionSite, findMission, type BuildOption, type Building, type MissionEvent } from '@mars-rover/sim';
import { planCoverage, planMission, type CoveragePlan, type OreDeposit, type WorldPoint } from '@mars-rover/terrain';
import { HudBadge, HudButton, HudMeter, HudPanel } from '@mars-rover/ui';
import { TerrainLabCanvas } from '../terrain-lab/TerrainLabCanvas';
import { MissionPlay } from './mission-play';

const kWh = (joules: number) => (joules / 3.6e6).toFixed(2);

/**
 * A playable mission (route `/mission/:missionId`). The page builds the same
 * site as the simulation worker – the map is deterministic – so it can draw
 * the terrain and preview routes at once, while the worker owns the clock.
 *
 * The player selects a harvester (click it or its button), picks an ore
 * field (button or click), sees the planned route and how A* searched for
 * it, and sends the harvester – or right-clicks the field to order it
 * straight away. A selected harvester shows its meander and how far it got.
 */
@Component({
  selector: 'app-mission-page',
  imports: [TerrainLabCanvas, RouterLink, HudBadge, HudButton, HudMeter, HudPanel],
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

  protected readonly selected = signal<OreDeposit | null>(null);
  protected readonly selectedHarvesterId = signal('harvester-1');
  protected readonly selectedHarvester = computed(
    () => this.play.state()?.harvesters.find((h) => h.id === this.selectedHarvesterId()) ?? null,
  );
  protected readonly showSearch = signal(true);
  protected readonly follow = signal(false);

  /** The camera starts between the base and the ore. */
  protected readonly frame = computed(() => {
    const site = this.site();
    if (!site) return null;
    const points = [site.terrain.base, ...site.ore];
    const center = { x: avg(points.map((p) => p.x)), z: avg(points.map((p) => p.z)) };
    return { center, radius: 520 };
  });

  /** Route out, sweep and route home for the selected field, with the search A* did for the way out. */
  protected readonly preview = computed(() => {
    const site = this.site();
    const field = this.selected();
    if (!site || !field) return null;
    const started = performance.now();
    const plan = planMission(site.costmap, site.layout.dock.approach, { center: field, radiusM: field.radiusM }, { path: { recordExpanded: true } });
    const from = site.layout.dock.approach;
    return plan && { plan, ms: performance.now() - started, straight: Math.hypot(field.x - from.x, field.z - from.z) };
  });

  /** The preview is for deciding; once the harvester works the field, its live route takes over. */
  protected readonly previewShown = computed(() => {
    const field = this.selected();
    return field !== null && this.selectedHarvester()?.fieldId !== field.id ? this.preview() : null;
  });

  /** Sweep plans per field, computed once: the same planner the simulation uses, so the same meander. */
  private readonly coverages = new Map<string, CoveragePlan | null>();

  /** The selected harvester's meander, and how far along it the field has been swept. */
  protected readonly harvesterSweep = computed(() => {
    const site = this.site();
    const harvester = this.selectedHarvester();
    const field = site?.ore.find((o) => o.id === harvester?.fieldId);
    if (!site || !harvester || !field) return null;
    if (!this.coverages.has(field.id)) this.coverages.set(field.id, planCoverage(site.costmap, { center: field, radiusM: field.radiusM }));
    const plan = this.coverages.get(field.id);
    return plan ? { path: plan.path, done: harvester.sweepCursor } : null;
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
  protected readonly buildButtons: Record<BuildOption['kind'], string> = { solar: 'Solar', battery: 'Storage', landingPad: 'Pad' };
  protected readonly buildHints: Record<BuildOption['kind'], string> = {
    solar: '+0.6 kW generation',
    battery: 'stores surplus, charges fast',
    landingPad: 'lets the lander bring another harvester',
  };

  /** Buildings under construction, for the progress readout. */
  protected readonly constructions = computed(() => this.play.state()?.buildings.filter((b) => b.status === 'building') ?? []);

  protected readonly goalShare = computed(() => {
    const state = this.play.state();
    return state ? Math.min(1, state.deliveredKg / state.goalKg) : 0;
  });

  protected readonly warps = [
    { warp: 0, label: 'Pause' },
    { warp: 60, label: '×60' },
    { warp: 180, label: '×180' },
  ];

  constructor() {
    // A new mission (or the same one again) starts with nothing selected.
    effect(() => {
      this.missionId();
      this.selected.set(null);
    });
  }

  protected start() {
    const mission = this.mission();
    if (mission) this.play.start(mission.id);
  }

  protected restart() {
    this.selected.set(null);
    this.follow.set(false);
    this.start();
  }

  protected select(field: OreDeposit) {
    this.selected.set(field);
  }

  /** A click on the map selects the harvester under it, else the ore field under it. */
  protected pick(point: WorldPoint) {
    const harvester = this.play.state()?.harvesters.find((h) => Math.hypot(h.position.x - point.x, h.position.z - point.z) <= 8);
    if (harvester) {
      this.selectedHarvesterId.set(harvester.id);
      this.selected.set(null);
      return;
    }
    const field = this.fieldAt(point);
    if (field) this.selected.set(field);
  }

  /** Right click on a field: the selected harvester goes there. */
  protected command(point: WorldPoint) {
    const field = this.fieldAt(point);
    if (!field || !this.play.state() || this.play.state()?.outcome) return;
    this.selected.set(field);
    this.play.assign(this.selectedHarvesterId(), field.id);
  }

  protected send() {
    const field = this.selected();
    if (field) this.play.assign(this.selectedHarvesterId(), field.id);
  }

  private fieldAt(point: WorldPoint): OreDeposit | null {
    return this.site()?.ore.find((o) => Math.hypot(o.x - point.x, o.z - point.z) <= o.radiusM + 10) ?? null;
  }

  /** 'harvester-2' → 'H2'. */
  protected readonly shortName = (id: string) => `H${id.split('-').pop()}`;

  protected readonly kW = (watts: number) => (watts / 1000).toFixed(1);

  protected readonly fieldName = (id: string | null) => (id ? `${id[0].toUpperCase()}${id.slice(1)} field` : '–');
  protected readonly kWh = kWh;
  protected readonly tonnes = (kg: number) => (kg / 1000).toFixed(1);
  protected readonly clock = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return `T+${h}:${String(m).padStart(2, '0')}`;
  };
  protected readonly starList = [1, 2, 3];

  protected readonly phaseLabels: Record<string, string> = {
    charging: 'Charging at the ship',
    outbound: 'Driving to the ore field',
    sweeping: 'Harvesting',
    returning: 'Returning to the refinery',
    unloading: 'Tipping the bin',
    docking: 'Back to the charging bay',
    queued: 'Waiting for the charging bay',
    parking: 'Driving to the parking spot',
    idle: 'Waiting for orders',
    stranded: 'Stranded – battery empty',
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
