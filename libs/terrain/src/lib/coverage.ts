import { z } from 'zod';
import { findPath } from './astar';
import { driveEnergyJ, type Costmap } from './costmap';
import { nearestNode, nodeToWorld, toCoord, type WorldPoint } from './grid';
import { heightAt } from './height-field';
import { DEG_TO_RAD, gradeToDeg } from './slope';

/**
 * How the harvester sweeps an ore field: parallel lanes ("Mäander",
 * boustrophedon) one tool width apart, driven alternately back and forth.
 */
export const CoverageOptionsSchema = z
  .object({
    swathM: z.number().positive().default(4).describe('Lane spacing = working width of the scraper'),
    sampleM: z.number().positive().default(2).describe('Spacing of the check points along a lane'),
    headingStepDeg: z.number().min(1).max(90).default(15).describe('Candidate lane directions are tried in these steps'),
    turnPenalty: z.number().min(0).default(25).describe('Cost of one end-of-lane turn, in metre-equivalents'),
    minSegmentM: z.number().min(0).default(6).describe('Lane pieces shorter than this are not worth driving'),
  })
  .meta({ id: 'CoverageOptions' });

export type CoverageOptions = z.input<typeof CoverageOptionsSchema>;

/** A disc-shaped field to cover. */
export interface CoverageArea {
  readonly center: WorldPoint;
  readonly radiusM: number;
}

export interface CoveragePlan {
  /** Lane direction in degrees (0 = +x/east, 90 = +z/north). */
  readonly headingDeg: number;
  /** Drivable lane pieces, each in driving order. */
  readonly segments: readonly (readonly WorldPoint[])[];
  /** The whole sweep: segments joined by turns and short detours. */
  readonly path: readonly WorldPoint[];
  readonly length: number;
  readonly energyJ: number;
  readonly turns: number;
  /** Share of the field's check points that lie on a driven lane (0–1). */
  readonly coveredShare: number;
  readonly cost: number;
}

/**
 * Plans the sweep of a field. Every candidate lane direction is laid out and
 * priced with the costmap's own vehicle model: climbing lanes cost energy
 * (that is never won back downhill), tilted lanes cost comfort, and every
 * obstacle that cuts a lane adds a turn. On a slope the winner therefore runs
 * along the contour lines – nobody has to tell the planner that.
 *
 * @returns the cheapest plan, or `null` if nothing in the field is drivable.
 */
export function planCoverage(costmap: Costmap, area: CoverageArea, input: CoverageOptions = {}): CoveragePlan | null {
  const options = CoverageOptionsSchema.parse(input);
  let best: CoveragePlan | null = null;
  for (let heading = 0; heading < 180; heading += options.headingStepDeg) {
    const plan = layOut(costmap, area, heading, options);
    if (plan && (!best || plan.cost < best.cost)) best = plan;
  }
  return best ? connect(costmap, best) : null;
}

type ParsedOptions = z.output<typeof CoverageOptionsSchema>;

/** Lanes for one heading, priced, but not yet joined into one path. */
function layOut(costmap: Costmap, area: CoverageArea, headingDeg: number, options: ParsedOptions): CoveragePlan | null {
  const { vehicle, weights, field } = costmap;
  const ux = Math.cos(headingDeg * DEG_TO_RAD);
  const uz = Math.sin(headingDeg * DEG_TO_RAD);
  const { swathM, sampleM } = options;

  const segments: WorldPoint[][] = [];
  let points = 0;
  let covered = 0;
  let lane = 0;
  for (let offset = -area.radiusM + swathM / 2; offset < area.radiusM; offset += swathM, lane++) {
    const half = Math.sqrt(Math.max(0, area.radiusM ** 2 - offset ** 2));
    const forward = lane % 2 === 0;
    let current: WorldPoint[] = [];
    const flush = () => {
      if ((current.length - 1) * sampleM >= options.minSegmentM) {
        segments.push(current);
        covered += current.length;
      }
      current = [];
    };
    for (let s = -half; s <= half; s += sampleM) {
      const along = forward ? s : -s;
      const p = {
        x: area.center.x - uz * offset + ux * along,
        z: area.center.z + ux * offset + uz * along,
      };
      points++;
      if (drivable(costmap, p, ux, uz)) current.push(p);
      else flush();
    }
    flush();
  }
  if (segments.length === 0) return null;

  let length = 0;
  let energyJ = 0;
  let tilt = 0;
  for (const segment of segments) {
    for (let k = 1; k < segment.length; k++) {
      const a = segment[k - 1];
      const b = segment[k];
      const rise = heightAt(field, b) - heightAt(field, a);
      const run = Math.hypot(b.x - a.x, b.z - a.z);
      const step = Math.hypot(run, rise);
      length += step;
      energyJ += driveEnergyJ(vehicle, step, rise);
      tilt += step * (gradeToDeg(rise / run) / vehicle.maxPitchDeg) ** 2;
    }
  }
  const turns = segments.length - 1;
  const cost =
    weights.distance * length + (weights.energyPerKj * energyJ) / 1000 + weights.tilt * tilt + options.turnPenalty * turns;
  return { headingDeg, segments, path: [], length, energyJ, turns, coveredShare: covered / points, cost };
}

/** Joins the segments: a straight turn where the ground allows it, an A* detour where it does not. */
function connect(costmap: Costmap, plan: CoveragePlan): CoveragePlan {
  const { grid } = costmap.field;
  const path: WorldPoint[] = [...plan.segments[0]];
  let length = plan.length;
  for (let k = 1; k < plan.segments.length; k++) {
    const from = path[path.length - 1];
    const to = plan.segments[k][0];
    const gap = Math.hypot(to.x - from.x, to.z - from.z);
    if (!straightIsClear(costmap, from, to)) {
      const detour = findPath(costmap, nearestNode(grid, from), nearestNode(grid, to), { turnPenalty: 0, maxExpansions: 20000 });
      if (detour) {
        for (const node of detour.nodes.slice(1, -1)) {
          const { i, j } = toCoord(grid, node);
          path.push(nodeToWorld(grid, i, j));
        }
        length += detour.length;
      } else length += gap;
    } else length += gap;
    path.push(...plan.segments[k]);
  }
  return { ...plan, path, length };
}

function straightIsClear(costmap: Costmap, a: WorldPoint, b: WorldPoint): boolean {
  const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (costmap.field.grid.cellSize / 2));
  for (let k = 1; k < steps; k++) {
    const t = k / steps;
    if (costmap.obstacles[nearestNode(costmap.field.grid, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })]) return false;
  }
  return true;
}

/** Can the vehicle stand at `p` facing (ux, uz)? Checks obstacles, pitch and roll. */
function drivable(costmap: Costmap, p: WorldPoint, ux: number, uz: number): boolean {
  const { grid } = costmap.field;
  const { i, j } = { i: (p.x - grid.originX) / grid.cellSize, j: (p.z - grid.originZ) / grid.cellSize };
  if (i < 0 || j < 0 || i > grid.cols - 1 || j > grid.rows - 1) return false;
  const n = nearestNode(grid, p);
  if (costmap.obstacles[n]) return false;
  const gx = costmap.gradX[n];
  const gz = costmap.gradZ[n];
  const pitch = Math.abs(gradeToDeg(gx * ux + gz * uz));
  const roll = Math.abs(gradeToDeg(-gx * uz + gz * ux));
  return pitch <= costmap.vehicle.maxPitchDeg && roll <= costmap.vehicle.maxRollDeg;
}
