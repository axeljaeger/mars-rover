import { z } from 'zod';
import { thermalErosion } from './erosion';
import { GridSpecSchema, nearestNode, nodeCount, nodeToWorld, toCoord, type WorldPoint } from './grid';
import { createHeightField, type HeightField } from './height-field';
import { fractalNoise, seededRandom, valueNoise } from './noise';
import { computeSlopeField, degToGrade } from './slope';

export const OreDepositSchema = z
  .object({
    id: z.string(),
    x: z.number().finite(),
    z: z.number().finite(),
    tonnes: z.number().positive(),
    radiusM: z.number().positive().default(30).describe('Radius of the ore field to sweep'),
  })
  .meta({ id: 'OreDeposit' });

export type OreDeposit = z.output<typeof OreDepositSchema>;

/**
 * Parameters of the procedural crater map. Defaults give the "Krater" mission:
 * a ~1.5 km simple crater whose wall steepness varies around the rim. Most of
 * it is cliff; in a few places slumping has left gentler slopes that are
 * drivable, but too steep to drive straight down. Gullies, scree from thermal
 * erosion and boulder fields roughen the wall. Nothing marks "the ramp": the
 * planner has to find the way in. Iron ore lies on the floor, the landed ship
 * sits outside the rim, near the gentlest part of the wall.
 */
export const CraterParamsSchema = z
  .object({
    seed: z.int().default(7),
    sizeM: z.number().min(200).max(8000).default(2000).describe('Edge length of the square map'),
    cellSize: z.number().min(1).max(50).default(5).describe('Grid resolution in metres'),
    diameterM: z.number().positive().default(1500).describe('Rim crest diameter'),
    depthM: z.number().positive().default(220).describe('Floor depth below the surrounding plain'),
    rimHeightM: z.number().min(0).default(50).describe('Rim crest height above the plain'),
    wallSlopeDeg: z.number().min(5).max(70).default(44).describe('Slope of the wall where it is steepest (cliff)'),
    rampSlopeDeg: z.number().min(5).max(70).default(33).describe('Slope of the wall where it is gentlest (slump)'),
    gentleShare: z.number().min(0).max(1).default(0.15).describe('Share of the rim with a gentle (slumped) wall'),
    gullyDepthM: z.number().min(0).default(6).describe('Depth of the erosion gullies running down the wall'),
    talusDeg: z.number().min(20).max(60).default(40).describe('Angle of repose for thermal erosion'),
    erosionIterations: z.int().min(0).max(200).default(30),
    boulderDensity: z.number().min(0).max(0.3).default(0.04).describe('Share of boulder nodes on a steep wall'),
    rimIrregularity: z.number().min(0).max(0.2).default(0.03).describe('Relative wobble of the rim radius'),
    roughnessM: z.number().min(0).default(2).describe('Amplitude of small-scale bumps'),
    oreDeposits: z.int().min(0).max(20).default(4).describe('Number of ore fields scattered over the floor'),
    ore: z.array(OreDepositSchema).optional().describe('Hand-placed ore fields (missions), instead of scattered ones'),
    baseDistanceM: z.number().positive().default(900).describe('Distance of the landing pad from the crater centre'),
    padRadiusM: z.number().positive().default(35).describe('Radius of the levelled landing pad'),
  })
  .refine((p) => wallWidth(p, p.rampSlopeDeg) < p.diameterM / 2 - 50, {
    message: 'gentlest wall is too gentle for the crater: it would swallow the floor',
    path: ['rampSlopeDeg'],
  })
  .refine((p) => p.baseDistanceM + p.padRadiusM < p.sizeM / 2, { message: 'base must lie on the map', path: ['baseDistanceM'] })
  .meta({ id: 'CraterParams' });

export type CraterParams = z.output<typeof CraterParamsSchema>;

export interface CraterMap {
  readonly params: CraterParams;
  readonly field: HeightField;
  /** Crater centre; the map is centred on it, so this is (0, 0). */
  readonly center: WorldPoint;
  /** Landed ship / home base, on a levelled pad outside the rim. */
  readonly base: WorldPoint;
  /** Directions (radians, from +x towards +z) where the wall is gentlest; not marked in the terrain. */
  readonly rampAngles: readonly number[];
  /** 1 = boulder: impassable node. Feed it to `createCostmap()`. */
  readonly obstacles: Uint8Array;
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
  const gentleWidth = wallWidth(params, params.rampSlopeDeg);
  const floorRadius = rimRadius - cliffWidth;

  // How gentle the wall is, as a smooth function of the direction around the rim.
  // Noise sampled on a circle is periodic, so there is no seam at ±180°.
  const angleNoise = (angle: number) => fractalNoise(params.seed + 31, Math.cos(angle) * 1.3 + 10, Math.sin(angle) * 1.3 + 10, 3);
  const samples = Array.from({ length: 720 }, (_, k) => angleNoise((k / 720) * 2 * Math.PI));
  const threshold = [...samples].sort((a, b) => a - b)[Math.floor(params.gentleShare * (samples.length - 1))];
  const gentleness = (angle: number) => 1 - smoothstep((angleNoise(angle) - threshold) / 0.12 + 0.5);

  // Gentlest directions: local minima of the noise that fall into the gentle share.
  const rampAngles = samples
    .map((value, k) => ({ value, angle: (k / 720) * 2 * Math.PI, k }))
    .filter(({ value, k }) => value < threshold && value <= samples[(k + 719) % 720] && value <= samples[(k + 1) % 720])
    .sort((a, b) => a.value - b.value)
    .map(({ angle }) => angle);

  // The ship landed near the gentlest wall – the crew picked the spot.
  const baseAngle = (rampAngles[0] ?? random() * 2 * Math.PI) + (random() - 0.5) * 0.25;
  const base = { x: Math.cos(baseAngle) * params.baseDistanceM, z: Math.sin(baseAngle) * params.baseDistanceM };

  const ground = (x: number, z: number) => {
    const r = Math.hypot(x, z);
    const angle = Math.atan2(z, x);
    // Rim wobble: a few lobes, so the wall is not perfectly round.
    const wobble = 1 + params.rimIrregularity * fractalNoise(params.seed + 11, Math.cos(angle) * 2 + 5, Math.sin(angle) * 2 + 5, 3);
    const gentle = gentleness(angle);
    const width = cliffWidth + (gentleWidth - cliffWidth) * gentle;
    const rim = rimRadius * wobble;
    const profile = craterProfile(params, r, width, rim);
    // Gullies: troughs running straight down the wall, deepest mid-wall. They cut the
    // old cliffs; the slumped, gentler stretches are younger and smoother.
    const t = (r - (rim - width)) / width;
    const onWall = t > 0 && t < 1 ? Math.sin(Math.PI * t) : 0;
    const ridge = 1 - Math.abs(valueNoise(params.seed + 41, (angle * rimRadius) / 35, r / 400));
    const gully = params.gullyDepthM * onWall * ridge ** 4 * (1 - 0.85 * gentle);
    // Bumps fade out on the inner floor so ore sites stay drivable.
    const bumps = params.roughnessM * fractalNoise(params.seed + 23, x / 120, z / 120, 4);
    const floorCalm = smoothstep((r - floorRadius * 0.5) / (floorRadius * 0.5));
    return profile - gully + bumps * (0.3 + 0.7 * floorCalm);
  };

  const padHeight = ground(base.x, base.z);
  const field = createHeightField(grid, (x, z) => {
    const h = ground(x, z);
    const d = Math.hypot(x - base.x, z - base.z);
    const blend = smoothstep((d - params.padRadiusM) / params.padRadiusM);
    return padHeight + (h - padHeight) * blend;
  });

  const n = nodeCount(grid);
  const nearBase = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    const { i, j } = toCoord(grid, k);
    const p = nodeToWorld(grid, i, j);
    if (Math.hypot(p.x - base.x, p.z - base.z) < params.padRadiusM * 2) nearBase[k] = 1;
  }
  thermalErosion(field, { talusDeg: params.talusDeg, iterations: params.erosionIterations, frozen: nearBase });

  // Boulders: rockfall litters steep slopes and the scree at their foot; the plains are mostly clear.
  const slope = computeSlopeField(field);
  const obstacles = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    const { i, j } = toCoord(grid, k);
    const p = nodeToWorld(grid, i, j);
    const r = Math.hypot(p.x, p.z);
    const steep = smoothstep((slope.slopeDeg[k] - 15) / 20);
    const apron = r < floorRadius + 20 && r > floorRadius - 80 ? 0.4 : 0;
    const density = params.boulderDensity * (0.05 + Math.max(steep, apron));
    if (!nearBase[k] && random() < density) obstacles[k] = 1;
  }

  if (params.ore) {
    // Hand-placed fields: the whole field is workable, not just its middle.
    for (let k = 0; k < n; k++) {
      const { i, j } = toCoord(grid, k);
      const p = nodeToWorld(grid, i, j);
      if (params.ore.some((o) => Math.hypot(p.x - o.x, p.z - o.z) < o.radiusM + 10)) obstacles[k] = 0;
    }
    return { params, field, center: { x: 0, z: 0 }, base, rampAngles, obstacles, ore: params.ore };
  }

  // Ore on the far half of the floor: every trip has to get down the wall.
  // Fields keep a gap between each other, so every sweep is its own job.
  const ore: OreDeposit[] = [];
  for (let n = 0, attempts = 0; n < params.oreDeposits && attempts < 200; attempts++) {
    const angle = baseAngle + Math.PI + (random() - 0.5) * Math.PI;
    const r = floorRadius * (0.2 + 0.5 * random());
    const tonnes = Math.round(20 + 40 * random());
    const deposit = {
      id: `ore-${n + 1}`,
      x: Math.round(Math.cos(angle) * r),
      z: Math.round(Math.sin(angle) * r),
      tonnes,
      radiusM: Math.round(15 + tonnes / 2),
    };
    if (ore.some((o) => Math.hypot(o.x - deposit.x, o.z - deposit.z) < o.radiusM + deposit.radiusM + 30)) continue;
    ore.push(deposit);
    n++;
  }

  // Keep the ore sites themselves clear of boulders.
  for (const deposit of ore) {
    const { i, j } = toCoord(grid, nearestNode(grid, deposit));
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) obstacles[(j + dj) * grid.cols + i + di] = 0;
  }

  return { params, field, center: { x: 0, z: 0 }, base, rampAngles, obstacles, ore };
}
