import { z } from 'zod';
import { GridSpecSchema, type WorldPoint } from './grid';
import { createHeightField, type HeightField } from './height-field';
import { fractalNoise, seededRandom } from './noise';
import { degToGrade } from './slope';

/**
 * Parameters of the procedural crater map. Defaults give the "Krater" mission:
 * a ~1.5 km simple crater whose wall is a cliff almost all the way round,
 * except for a few landslide ramps. The ramps are drivable, but too steep to
 * drive straight down. Iron ore lies on the floor, the landed ship sits
 * outside the rim.
 */
export const CraterParamsSchema = z
  .object({
    seed: z.int().default(7),
    sizeM: z.number().min(200).max(8000).default(2000).describe('Edge length of the square map'),
    cellSize: z.number().min(1).max(50).default(5).describe('Grid resolution in metres'),
    diameterM: z.number().positive().default(1500).describe('Rim crest diameter'),
    depthM: z.number().positive().default(220).describe('Floor depth below the surrounding plain'),
    rimHeightM: z.number().min(0).default(50).describe('Rim crest height above the plain'),
    wallSlopeDeg: z.number().min(5).max(70).default(42).describe('Steepest slope of the cliff wall'),
    rampSlopeDeg: z.number().min(5).max(70).default(34).describe('Steepest slope of a landslide ramp'),
    ramps: z.int().min(0).max(6).default(2).describe('Number of landslide ramps into the crater'),
    rampWidthM: z.number().positive().default(160).describe('Width of a ramp at mid-wall'),
    rimIrregularity: z.number().min(0).max(0.2).default(0.03).describe('Relative wobble of the rim radius'),
    roughnessM: z.number().min(0).default(2).describe('Amplitude of small-scale bumps'),
    oreDeposits: z.int().min(0).max(20).default(4),
    baseDistanceM: z.number().positive().default(900).describe('Distance of the landing pad from the crater centre'),
    padRadiusM: z.number().positive().default(35).describe('Radius of the levelled landing pad'),
  })
  .refine((p) => wallWidth(p, p.rampSlopeDeg) < p.diameterM / 2 - 50, {
    message: 'ramp is too gentle for the crater: its wall would swallow the floor',
    path: ['rampSlopeDeg'],
  })
  .refine((p) => p.baseDistanceM + p.padRadiusM < p.sizeM / 2, { message: 'base must lie on the map', path: ['baseDistanceM'] })
  .meta({ id: 'CraterParams' });

export type CraterParams = z.output<typeof CraterParamsSchema>;

export const OreDepositSchema = z
  .object({
    id: z.string(),
    x: z.number().finite(),
    z: z.number().finite(),
    tonnes: z.number().positive(),
  })
  .meta({ id: 'OreDeposit' });

export type OreDeposit = z.output<typeof OreDepositSchema>;

export interface CraterMap {
  readonly params: CraterParams;
  readonly field: HeightField;
  /** Crater centre; the map is centred on it, so this is (0, 0). */
  readonly center: WorldPoint;
  /** Landed ship / home base, on a levelled pad outside the rim. */
  readonly base: WorldPoint;
  /** Direction (radians, from +x towards +z) of each landslide ramp. */
  readonly rampAngles: readonly number[];
  readonly ore: readonly OreDeposit[];
}

const smoothstep = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** Softplus: a smooth `max(0, x)`. */
const softplus = (x: number) => (x > 30 ? x : Math.log1p(Math.exp(x)));

/** Rounding of toe and crest, as a fraction of the wall width. */
const WALL_ROUNDING = 0.08;

/** A straight ramp from 0 to 1 over t ∈ [0, 1] with rounded ends (talus slope). */
const roundedRamp = (t: number) =>
  WALL_ROUNDING * (softplus(t / WALL_ROUNDING) - softplus((t - 1) / WALL_ROUNDING));
const RAMP_SPAN = roundedRamp(1) - roundedRamp(0);

/**
 * Radial width of a crater wall whose steepest part has the given slope.
 * Crater walls are talus slopes at a fairly constant angle, so the wall is a
 * straight ramp with rounded toe and crest, not an S-curve.
 */
export function wallWidth(params: { depthM: number; rimHeightM: number }, slopeDeg: number): number {
  return (params.depthM + params.rimHeightM) / (RAMP_SPAN * degToGrade(slopeDeg));
}

/**
 * Radial crater profile (height in metres at distance `r` from the centre),
 * before noise:
 *
 * - floor at `-depth` inside `rimRadius - width`,
 * - a wall of the given radial width up to the rim crest,
 * - outside the rim an ejecta blanket falling off with `(R / r)³`.
 */
export function craterProfile(params: CraterParams, r: number, width: number, rimRadius = params.diameterM / 2): number {
  if (r >= rimRadius) return params.rimHeightM * (rimRadius / r) ** 3;
  const t = (r - (rimRadius - width)) / width;
  const wall = (roundedRamp(t) - roundedRamp(0)) / RAMP_SPAN;
  return -params.depthM + (params.depthM + params.rimHeightM) * Math.max(0, wall);
}

/** Smallest absolute difference between two angles, in radians. */
const angleBetween = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** Generates the crater map. Same parameters, same map – byte for byte. */
export function generateCrater(input: z.input<typeof CraterParamsSchema> = {}): CraterMap {
  const params = CraterParamsSchema.parse(input);
  const half = params.sizeM / 2;
  const cells = Math.round(params.sizeM / params.cellSize);
  const grid = GridSpecSchema.parse({
    cols: cells + 1,
    rows: cells + 1,
    cellSize: params.cellSize,
    originX: -half,
    originZ: -half,
  });

  const random = seededRandom(params.seed);
  const rimRadius = params.diameterM / 2;
  const cliffWidth = wallWidth(params, params.wallSlopeDeg);
  const rampWidth = wallWidth(params, params.rampSlopeDeg);
  const floorRadius = rimRadius - cliffWidth;
  const midWall = rimRadius - cliffWidth / 2;

  const baseAngle = random() * 2 * Math.PI;
  const base = { x: Math.cos(baseAngle) * params.baseDistanceM, z: Math.sin(baseAngle) * params.baseDistanceM };

  // The first ramp lies roughly on the base's side, the others spread around the crater.
  const rampAngles = Array.from(
    { length: params.ramps },
    (_, k) => baseAngle + (k * 2 * Math.PI) / params.ramps + (random() - 0.5) * 0.6,
  );

  /** 1 inside a ramp, 0 on the cliff, smooth in between. */
  const rampness = (angle: number) => {
    let best = 0;
    for (const rampAngle of rampAngles) {
      const offset = angleBetween(angle, rampAngle) * midWall - params.rampWidthM / 2;
      best = Math.max(best, 1 - smoothstep(offset / 50 + 0.5));
    }
    return best;
  };

  const ground = (x: number, z: number) => {
    const r = Math.hypot(x, z);
    const angle = Math.atan2(z, x);
    // Rim wobble: a few lobes, so the wall is not perfectly round.
    const wobble = 1 + params.rimIrregularity * fractalNoise(params.seed + 11, Math.cos(angle) * 2 + 5, Math.sin(angle) * 2 + 5, 3);
    const width = cliffWidth + (rampWidth - cliffWidth) * rampness(angle);
    const profile = craterProfile(params, r, width, rimRadius * wobble);
    // Bumps fade out on the inner floor so ore sites stay drivable.
    const bumps = params.roughnessM * fractalNoise(params.seed + 23, x / 120, z / 120, 4);
    const floorCalm = smoothstep((r - floorRadius * 0.5) / (floorRadius * 0.5));
    return profile + bumps * (0.3 + 0.7 * floorCalm);
  };

  const padHeight = ground(base.x, base.z);
  const field = createHeightField(grid, (x, z) => {
    const h = ground(x, z);
    const d = Math.hypot(x - base.x, z - base.z);
    const blend = smoothstep((d - params.padRadiusM) / params.padRadiusM);
    return padHeight + (h - padHeight) * blend;
  });

  // Ore on the far half of the floor: every trip has to use a ramp.
  const ore: OreDeposit[] = [];
  for (let n = 0; n < params.oreDeposits; n++) {
    const angle = baseAngle + Math.PI + (random() - 0.5) * Math.PI;
    const r = floorRadius * (0.2 + 0.5 * random());
    ore.push({
      id: `ore-${n + 1}`,
      x: Math.round(Math.cos(angle) * r),
      z: Math.round(Math.sin(angle) * r),
      tonnes: Math.round(20 + 40 * random()),
    });
  }

  return { params, field, center: { x: 0, z: 0 }, base, rampAngles, ore };
}
