import { Component, computed, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  countSwitchbacks,
  createCostmap,
  findPath,
  generateCrater,
  nearestNode,
  type WorldPoint,
} from '@mars-rover/terrain';
import { TerrainLabCanvas } from './TerrainLabCanvas';
import { slopeColors, traversableSlopeDeg } from './terrain-mesh';

const css = ([r, g, b]: readonly number[]) => `rgb(${r * 255} ${g * 255} ${b * 255})`;

/**
 * Debug view for the terrain planner (route `/lab/crater`): procedural crater,
 * slope classes for the current vehicle limits, and the A* route from the
 * base to the selected goal. Everything runs in the browser on the
 * framework-free `@mars-rover/terrain` lib.
 */
@Component({
  selector: 'app-terrain-lab',
  imports: [TerrainLabCanvas, RouterLink],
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

  protected readonly plan = computed(() => {
    const { field } = this.crater();
    const started = performance.now();
    const path = findPath(this.costmap(), nearestNode(field.grid, this.crater().base), nearestNode(field.grid, this.goal()), {
      turnPenalty: this.turnPenalty(),
    });
    const ms = performance.now() - started;
    return { path, ms, switchbacks: path ? countSwitchbacks(field.grid, path.nodes, this.crater().center, { band: [250, 760] }) : 0 };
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
