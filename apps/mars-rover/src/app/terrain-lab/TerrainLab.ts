import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { SimEvent } from '@mars-rover/sim';
import {
  countSwitchbacks,
  findPath,
  nearestNode,
  planMission,
  type OreDeposit,
  type WorldPoint,
} from '@mars-rover/terrain';
import { createCraterSite } from './crater-site';
import { HarvesterRun } from './harvester-run';
import { TerrainLabCanvas } from './TerrainLabCanvas';
import { slopeColors, traversableSlopeDeg } from './terrain-mesh';
import { HudBadge, HudButton, HudMeter, HudPanel } from '@mars-rover/ui';

const isDeposit = (point: WorldPoint): point is OreDeposit => 'radiusM' in point;

const css = ([r, g, b]: readonly number[]) => `rgb(${r * 255} ${g * 255} ${b * 255})`;

/**
 * Debug view for the terrain planner (route `/lab/crater`): procedural crater,
 * slope classes for the current vehicle limits, and the trip from the base:
 * A* route out, meander sweep of the selected ore field, A* route home. Everything runs in the browser on the
 * framework-free `@mars-rover/terrain` lib.
 */
@Component({
  selector: 'app-terrain-lab',
  imports: [TerrainLabCanvas, RouterLink, HudBadge, HudButton, HudMeter, HudPanel],
  templateUrl: './TerrainLab.html',
  styleUrl: './TerrainLab.css',
  providers: [HarvesterRun],
})
export class TerrainLab {
  protected readonly seed = signal(7);
  protected readonly maxPitchDeg = signal(25);
  protected readonly maxRollDeg = signal(30);
  /** Cost of a hairpin; 0 shows the jittery zig-zag of plain A*. */
  protected readonly turnPenalty = signal(40);

  protected readonly run = inject(HarvesterRun);
  protected readonly follow = signal(true);

  private readonly siteParams = computed(() => ({
    seed: this.seed(),
    maxPitchDeg: this.maxPitchDeg(),
    maxRollDeg: this.maxRollDeg(),
  }));
  /** Crater, base buildings and costmap; the simulation worker builds the same site from the same parameters. */
  protected readonly site = computed(() => createCraterSite(this.siteParams()));
  protected readonly crater = computed(() => this.site().crater);
  protected readonly costmap = computed(() => this.site().costmap);
  protected readonly boulderCount = computed(() => this.crater().obstacles.reduce((sum, rock) => sum + rock, 0));
  /** Defaults to the first ore deposit whenever a new crater is generated. */
  protected readonly goal = linkedSignal<WorldPoint>(() => this.crater().ore[0] ?? this.crater().center);

  /**
   * An ore deposit as goal plans a whole trip (out, sweep, home);
   * any other point just the route there.
   */
  protected readonly plan = computed(() => {
    const { field, center } = this.crater();
    // Trips start where the harvester leaves the charging bay; the ship itself is an obstacle.
    const base = this.site().layout.dock.approach;
    const goal = this.goal();
    const pathOptions = { turnPenalty: this.turnPenalty() };
    const started = performance.now();
    const mission = isDeposit(goal)
      ? planMission(this.costmap(), base, { center: goal, radiusM: goal.radiusM }, { path: pathOptions })
      : null;
    const path = mission
      ? mission.outbound
      : findPath(this.costmap(), nearestNode(field.grid, base), nearestNode(field.grid, goal), pathOptions);
    const ms = performance.now() - started;
    const switchbacks = path ? countSwitchbacks(field.grid, path.nodes, center, { band: [250, 760] }) : 0;
    return { path, mission, ms, switchbacks };
  });

  protected readonly legend = computed(() => [
    { color: css(slopeColors.free), label: `≤ ${this.maxPitchDeg()}° – any direction` },
    {
      color: css(slopeColors.traverse),
      label: `≤ ${traversableSlopeDeg(this.costmap().vehicle).toFixed(0)}° – diagonal only`,
    },
    { color: css(slopeColors.blocked), label: 'impassable' },
    { color: 'rgb(56 43 38)', label: `boulders (${this.boulderCount()})` },
  ]);

  protected readonly kWh = (joules: number) => (joules / 3.6e6).toFixed(2);

  protected setNumber(target: { set(value: number): void }, event: Event) {
    target.set(Number((event.target as HTMLInputElement).value));
  }

  protected newCrater() {
    this.run.stop();
    this.seed.update((seed) => seed + 1);
  }

  /** Sends the harvester to shuttle between the selected ore field and the base. */
  protected startRun() {
    const goal = this.goal();
    if (isDeposit(goal)) this.run.start(this.siteParams(), goal.id);
  }

  protected readonly warps = [10, 60, 300];
  protected readonly depositId = computed(() => this.depositOf(this.goal())?.id ?? '');

  /** Battery, reserve and bin as percentages for the gauges. */
  protected readonly gauges = computed(() => {
    const state = this.run.state();
    if (!state) return null;
    const percent = (part: number, whole: number) => Math.max(0, Math.min(100, (part / whole) * 100));
    return {
      battery: percent(state.batteryJ, state.capacityJ),
      reserve: percent(state.reserveJ, state.capacityJ),
      bin: percent(state.loadKg, state.hopperKg),
      field: percent(state.fieldRemainingKg, (this.depositOf(this.goal())?.tonnes ?? 1) * 1000),
    };
  });

  protected readonly clock = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return `T+${h}:${String(m).padStart(2, '0')}`;
  };

  protected readonly phaseLabels: Record<string, string> = {
    charging: 'Charging at the ship',
    outbound: 'Driving to the ore field',
    sweeping: 'Harvesting',
    returning: 'Returning to the refinery',
    unloading: 'Tipping the bin',
    docking: 'Back to the charging bay',
    idle: 'Idle',
    stranded: 'Stranded – battery empty',
  };

  protected describe(event: SimEvent): string {
    switch (event.type) {
      case 'assigned':
        return `Assigned to ${event.fieldId}`;
      case 'noSweep':
        return `No drivable lane in ${event.fieldId}`;
      case 'moving':
        return 'Driving to a picked point';
      case 'noRoute':
        return 'No route to the picked point';
      case 'departed':
        return `Trip ${event.trip} – ${event.cells} cells${event.direct ? ', straight from the refinery' : ''} (${this.kWh(event.plannedJ)} kWh planned)`;
      case 'sweepStarted':
        return 'Scraping';
      case 'turnedBack':
        return {
          reserve: `Return reserve reached (${this.kWh(event.reserveJ)} kWh) – turning back`,
          hopperFull: 'Bin full – turning back',
          noCells: 'No free cell left – turning back',
          depleted: 'Field exhausted – turning back',
        }[event.reason];
      case 'unloaded':
        return `Unloaded ${(event.kg / 1000).toFixed(2)} t`;
      case 'docked':
        return `Docked with ${this.kWh(event.batteryJ)} kWh left`;
      case 'outOfRange':
        return `Field out of range: needs ${this.kWh(event.neededJ)} kWh`;
      case 'depleted':
        return 'Ore field exhausted';
      case 'stranded':
        return 'Battery empty – solar keeps only the electronics alive';
    }
  }

  private depositOf(point: WorldPoint): OreDeposit | null {
    return isDeposit(point) ? point : null;
  }
}
