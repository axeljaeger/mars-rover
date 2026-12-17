import { Component, computed, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  countSwitchbacks,
  createCostmap,
  findPath,
  generateCrater,
  nearestNode,
  planMission,
  type OreDeposit,
  type WorldPoint,
} from '@mars-rover/terrain';
import { TerrainLabCanvas } from './TerrainLabCanvas';
import { slopeColors, traversableSlopeDeg } from './terrain-mesh';
import { HudBadge, HudButton, HudPanel } from '@mars-rover/ui';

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
  imports: [TerrainLabCanvas, RouterLink, HudBadge, HudButton, HudPanel],
  templateUrl: './TerrainLab.html',
  styleUrl: './TerrainLab.css',
})
export class TerrainLab {
  protected readonly seed = signal(7);
  protected readonly maxPitchDeg = signal(25);
  protected readonly maxRollDeg = signal(30);
  /** Cost of a hairpin; 0 shows the jittery zig-zag of plain A*. */
  protected readonly turnPenalty = signal(40);

  protected readonly crater = computed(() => generateCrater({ seed: this.seed() }));
  protected readonly costmap = computed(() =>
    createCostmap(
      this.crater().field,
      { vehicle: { maxPitchDeg: this.maxPitchDeg(), maxRollDeg: this.maxRollDeg() } },
      this.crater().obstacles,
    ),
  );
  protected readonly boulderCount = computed(() => this.crater().obstacles.reduce((sum, rock) => sum + rock, 0));
  /** Defaults to the first ore deposit whenever a new crater is generated. */
  protected readonly goal = linkedSignal<WorldPoint>(() => this.crater().ore[0] ?? this.crater().center);

  /**
   * An ore deposit as goal plans a whole trip (out, sweep, home);
   * any other point just the route there.
   */
  protected readonly plan = computed(() => {
    const { field, base, center } = this.crater();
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
    this.seed.update((seed) => seed + 1);
  }
}
