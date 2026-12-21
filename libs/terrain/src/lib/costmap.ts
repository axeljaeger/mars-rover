import { z } from 'zod';
import { inBounds, nodeCount, toCoord, toIndex, type GridStep } from './grid';
import type { HeightField } from './height-field';
import { computeSlopeField, gradeToDeg, type SlopeField } from './slope';

/**
 * What the vehicle can do and what driving costs it.
 *
 * Defaults describe a ~1 t electric harvester on Mars: soft regolith gives a
 * high rolling resistance, and climbing is the dominant energy sink.
 */
export const VehicleProfileSchema = z
  .object({
    maxPitchDeg: z.number().min(1).max(89).default(25).describe('Steepest grade the vehicle may drive up or down'),
    maxRollDeg: z.number().min(1).max(89).default(30).describe('Steepest side slope before it risks tipping over'),
    massKg: z.number().positive().default(950),
    gravity: z.number().positive().default(3.721).describe('m/s², Mars'),
    rollingResistance: z.number().min(0).max(1).default(0.15).describe('Rolling resistance coefficient on regolith'),
    drivetrainEfficiency: z.number().gt(0).max(1).default(0.75).describe('Battery to wheel'),
  })
  .meta({ id: 'VehicleProfile' });

export type VehicleProfile = z.output<typeof VehicleProfileSchema>;

/**
 * How the planner trades distance against energy and comfort.
 * The cost of a move is
 * `distance · length + energyPerKj · energy + tilt · length · ((pitch/maxPitch)² + (roll/maxRoll)²)
 *  + roughness · length · unevenness`.
 */
export const CostWeightsSchema = z
  .object({
    distance: z.number().min(0).default(1).describe('Cost per metre driven'),
    energyPerKj: z.number().min(0).default(1).describe('Cost per kJ drawn from the battery'),
    tilt: z.number().min(0).default(1).describe('Penalty per metre at the pitch/roll limit; prefers gentle slopes'),
    roughness: z.number().min(0).default(2).describe('Penalty per metre driven per metre of local unevenness'),
  })
  .meta({ id: 'CostWeights' });

export type CostWeights = z.output<typeof CostWeightsSchema>;

export const CostmapOptionsSchema = z.object({
  vehicle: VehicleProfileSchema.prefault({}),
  weights: CostWeightsSchema.prefault({}),
});

export type CostmapOptions = z.input<typeof CostmapOptionsSchema>;

/** Everything the planner needs: terrain, its slopes, obstacles and the cost model. */
export interface Costmap extends SlopeField {
  /** Local unevenness per node in metres: how far it sticks out of its neighbours' mean. */
  readonly roughness: Float32Array;
  readonly field: HeightField;
  readonly vehicle: VehicleProfile;
  readonly weights: CostWeights;
  /** 1 = impassable node (rock, building). */
  readonly obstacles: Uint8Array;
}

export function createCostmap(field: HeightField, options: CostmapOptions = {}, obstacles?: Uint8Array): Costmap {
  const { vehicle, weights } = CostmapOptionsSchema.parse(options);
  const n = nodeCount(field.grid);
  if (obstacles && obstacles.length !== n) throw new RangeError(`obstacles must have ${n} entries`);
  return {
    field,
    vehicle,
    weights,
    obstacles: obstacles ?? new Uint8Array(n),
    roughness: computeRoughness(field),
    ...computeSlopeField(field),
  };
}

/**
 * |h − mean of the four direct neighbours| per node. Zero on any plane,
 * however steep, so it measures bumps, gullies and rubble, not slope.
 */
export function computeRoughness({ grid, heights }: HeightField): Float32Array {
  const { cols, rows } = grid;
  const roughness = new Float32Array(heights.length);
  for (let j = 1; j < rows - 1; j++) {
    for (let i = 1; i < cols - 1; i++) {
      const n = j * cols + i;
      const mean = (heights[n - 1] + heights[n + 1] + heights[n - cols] + heights[n + cols]) / 4;
      roughness[n] = Math.abs(heights[n] - mean);
    }
  }
  return roughness;
}

export type BlockReason = 'outside' | 'obstacle' | 'pitch' | 'roll';

export interface MoveEvaluation {
  /** Why the move is impossible, or `null` if it can be driven. */
  readonly blocked: BlockReason | null;
  /** Planner cost (≥ 0). `Infinity` when blocked. */
  readonly cost: number;
  /** Driven distance along the surface in metres. */
  readonly length: number;
  /** Battery energy in joules (≥ 0; no regenerative braking). */
  readonly energyJ: number;
  /** Signed pitch in degrees: positive = uphill. */
  readonly pitchDeg: number;
  /** Side tilt in degrees (unsigned). */
  readonly rollDeg: number;
}

/**
 * Battery energy for a stretch of `length` metres (along the surface) that
 * climbs `rise` metres: rolling resistance plus potential energy, divided by
 * drivetrain efficiency. Downhill the slope helps until it fully cancels
 * rolling resistance; there is no regenerative braking, so it never goes below 0.
 */
export function driveEnergyJ(vehicle: VehicleProfile, length: number, rise: number): number {
  const mechanical = vehicle.massKg * vehicle.gravity * (vehicle.rollingResistance * length + rise);
  return Math.max(0, mechanical) / vehicle.drivetrainEfficiency;
}

/**
 * Evaluates moving from node `from` by `step`. The result depends on the
 * direction: the same edge is cheap downhill and expensive uphill, and a
 * slope that is too steep to climb head-on can still be traversed diagonally.
 */
export function evaluateMove(costmap: Costmap, from: number, step: GridStep): MoveEvaluation {
  const { field, vehicle, weights } = costmap;
  const { grid, heights } = field;
  const { i, j } = toCoord(grid, from);
  const ti = i + step.di;
  const tj = j + step.dj;
  if (!inBounds(grid, ti, tj)) return blocked('outside');
  const to = toIndex(grid, ti, tj);
  if (costmap.obstacles[from] || costmap.obstacles[to] || crossesObstacle(costmap, i, j, step)) return blocked('obstacle');

  const run = Math.hypot(step.di, step.dj) * grid.cellSize;
  const rise = heights[to] - heights[from];
  // Long moves pass between nodes: a crest there (a bank narrower than two
  // cells) would be jumped. So the pitch counts up to the midpoint and from it.
  const brushedBy = brushed(i, j, step);
  const mid = brushedBy.length
    ? (step.di !== 0 && step.dj !== 0 && Math.abs(step.di) === Math.abs(step.dj)
        ? heights[from] + heights[to] + brushedBy.reduce((sum, [bi, bj]) => sum + heights[toIndex(grid, bi, bj)], 0)
        : brushedBy.reduce((sum, [bi, bj]) => sum + heights[toIndex(grid, bi, bj)], 0) * 2) / 4
    : (heights[from] + heights[to]) / 2;
  // Twice the larger half-rise: equals |rise| on an even slope, more over a crest or into a dip.
  const steepest = Math.max(Math.abs(mid - heights[from]), Math.abs(heights[to] - mid)) * 2;
  const pitchDeg = (rise < 0 ? -1 : 1) * gradeToDeg(steepest / run);

  // Side slope: gradient (averaged over both ends) projected onto the normal of the heading.
  const ux = (step.di * grid.cellSize) / run;
  const uz = (step.dj * grid.cellSize) / run;
  const gx = (costmap.gradX[from] + costmap.gradX[to]) / 2;
  const gz = (costmap.gradZ[from] + costmap.gradZ[to]) / 2;
  const rollDeg = gradeToDeg(Math.abs(gx * -uz + gz * ux));

  const length = Math.hypot(run, rise);
  const energyJ = driveEnergyJ(vehicle, length, rise);
  const reason: BlockReason | null =
    Math.abs(pitchDeg) > vehicle.maxPitchDeg ? 'pitch' : rollDeg > vehicle.maxRollDeg ? 'roll' : null;
  if (reason) return { blocked: reason, cost: Infinity, length, energyJ, pitchDeg, rollDeg };

  const tilt = (pitchDeg / vehicle.maxPitchDeg) ** 2 + (rollDeg / vehicle.maxRollDeg) ** 2;
  const unevenness = (costmap.roughness[from] + costmap.roughness[to]) / 2;
  const cost =
    weights.distance * length +
    (weights.energyPerKj * energyJ) / 1000 +
    weights.tilt * length * tilt +
    weights.roughness * length * unevenness;
  return { blocked: null, cost, length, energyJ, pitchDeg, rollDeg };
}

/**
 * Diagonal and knight moves pass between nodes. Without this check they would
 * cut corners of obstacles, or jump clean over a one-node-thick wall.
 */
function crossesObstacle({ obstacles, field: { grid } }: Costmap, i: number, j: number, step: GridStep): boolean {
  return brushed(i, j, step).some(([ti, tj]) => obstacles[toIndex(grid, ti, tj)] === 1);
}

/** Nodes the straight line from (i, j) to (i + di, j + dj) brushes past; none for a straight step. */
function brushed(i: number, j: number, { di, dj }: GridStep): [number, number][] {
  const ai = Math.abs(di);
  const aj = Math.abs(dj);
  if (ai + aj < 2) return [];
  return ai === 2
    ? [[i + di / 2, j], [i + di / 2, j + dj]]
    : aj === 2
      ? [[i, j + dj / 2], [i + di, j + dj / 2]]
      : [[i + di, j], [i, j + dj]];
}

function blocked(reason: BlockReason): MoveEvaluation {
  return { blocked: reason, cost: Infinity, length: 0, energyJ: 0, pitchDeg: 0, rollDeg: 0 };
}

/**
 * Lower bound of the cost from `from` to `to`, used as A* heuristic.
 *
 * Admissible because the driven length is at least the straight horizontal
 * distance, the summed per-move energy is at least the energy of the net
 * climb, and the tilt penalty is never negative.
 */
export function costLowerBound(costmap: Costmap, from: number, to: number): number {
  const { grid, heights } = costmap.field;
  const a = toCoord(grid, from);
  const b = toCoord(grid, to);
  const distance = Math.hypot(b.i - a.i, b.j - a.j) * grid.cellSize;
  const energyJ = driveEnergyJ(costmap.vehicle, distance, heights[to] - heights[from]);
  return costmap.weights.distance * distance + (costmap.weights.energyPerKj * energyJ) / 1000;
}
