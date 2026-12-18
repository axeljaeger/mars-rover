import { z } from 'zod';
import { OreDepositSchema, type OreDeposit } from './crater';
import { GridSpecSchema, nodeCount, nodeToWorld, toCoord, type WorldPoint } from './grid';
import { createHeightField, type HeightField } from './height-field';
import { fractalNoise, seededRandom } from './noise';

const PointSchema = z.object({ x: z.number().finite(), z: z.number().finite() });

/**
 * A ridge: a rocky bank along a polyline. Its flanks are steeper than any
 * vehicle may drive, its ends taper into the plain – the way round is there,
 * but the planner has to find it.
 */
export const RidgeSchema = z
  .object({
    points: z.array(PointSchema).min(2).describe('Crest line, in world metres'),
    heightM: z.number().positive().default(10),
    widthM: z.number().positive().default(8).describe('Half width of the bank (Gaussian sigma)'),
    taperM: z.number().min(0).default(40).describe('Length over which the ends fade into the plain'),
  })
  .meta({ id: 'Ridge' });

export type Ridge = z.output<typeof RidgeSchema>;

/**
 * Parameters of a plain map – the setting of the first mission: almost flat,
 * a few boulders, a hand-placed ridge or two. Shapes are placed by hand so the
 * mission tells its story; noise only adds texture.
 */
export const PlainParamsSchema = z
  .object({
    seed: z.int().default(1),
    sizeM: z.number().min(100).max(4000).default(640).describe('Edge length of the square map'),
    cellSize: z.number().min(1).max(50).default(5).describe('Grid resolution in metres'),
    undulationM: z.number().min(0).default(3).describe('Amplitude of the long, gentle swells'),
    roughnessM: z.number().min(0).default(0.6).describe('Amplitude of small-scale bumps'),
    boulderDensity: z.number().min(0).max(0.2).default(0.006).describe('Share of boulder nodes on open ground'),
    ridgeBoulderDensity: z.number().min(0).max(0.5).default(0.12).describe('Share of boulder nodes on ridge flanks'),
    base: PointSchema.describe('Where the ship has landed'),
    padRadiusM: z.number().positive().default(55).describe('Radius of the levelled pad around the ship'),
    ridges: z.array(RidgeSchema).default([]),
    ore: z.array(OreDepositSchema).default([]),
  })
  .meta({ id: 'PlainParams' });

export type PlainParams = z.output<typeof PlainParamsSchema>;

/** What every map gives the simulation: terrain, base position, rocks and ore. */
export interface TerrainMap {
  readonly field: HeightField;
  readonly base: WorldPoint;
  /** 1 = boulder: impassable node. Feed it to `createCostmap()`. */
  readonly obstacles: Uint8Array;
  readonly ore: readonly OreDeposit[];
}

export interface PlainMap extends TerrainMap {
  readonly params: PlainParams;
}

const smoothstep = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** Distance from `p` to the polyline, and how far along it the closest point lies (metres from the start). */
function polylineDistance(points: readonly WorldPoint[], p: WorldPoint): { distance: number; along: number; length: number } {
  let best = Infinity;
  let bestAlong = 0;
  let walked = 0;
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1];
    const b = points[k];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const segment = Math.hypot(dx, dz);
    const t = segment > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (segment * segment))) : 0;
    const d = Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);
    if (d < best) {
      best = d;
      bestAlong = walked + segment * t;
    }
    walked += segment;
  }
  return { distance: best, along: bestAlong, length: walked };
}

/** Height a ridge adds at `p`: a Gaussian bank, full height in the middle, fading out at both ends. */
export function ridgeHeight(ridge: Ridge, p: WorldPoint): number {
  const { distance, along, length } = polylineDistance(ridge.points, p);
  const ends = ridge.taperM > 0 ? smoothstep(Math.min(along, length - along) / ridge.taperM) : 1;
  return ridge.heightM * ends * Math.exp(-0.5 * (distance / ridge.widthM) ** 2);
}

/** Generates a plain map. Same parameters, same map – byte for byte. */
export function generatePlain(input: z.input<typeof PlainParamsSchema>): PlainMap {
  const params = PlainParamsSchema.parse(input);
  const half = params.sizeM / 2;
  const cells = Math.round(params.sizeM / params.cellSize);
  const grid = GridSpecSchema.parse({ cols: cells + 1, rows: cells + 1, cellSize: params.cellSize, originX: -half, originZ: -half });
  const { base, padRadiusM } = params;

  const ground = (x: number, z: number) => {
    const swell = params.undulationM * fractalNoise(params.seed + 3, x / 220, z / 220, 3);
    const bumps = params.roughnessM * fractalNoise(params.seed + 17, x / 25, z / 25, 3);
    const ridges = params.ridges.reduce((sum, ridge) => sum + ridgeHeight(ridge, { x, z }), 0);
    return swell + bumps + ridges;
  };
  const padHeight = ground(base.x, base.z);
  const field = createHeightField(grid, (x, z) => {
    const blend = smoothstep((Math.hypot(x - base.x, z - base.z) - padRadiusM) / padRadiusM);
    return padHeight + (ground(x, z) - padHeight) * blend;
  });

  // Boulders: a few on open ground, many on the ridge flanks (rockfall from the crest).
  // Kept off the pad and the ore fields, so the start and the work are never walled in.
  const random = seededRandom(params.seed);
  const n = nodeCount(grid);
  const obstacles = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    const { i, j } = toCoord(grid, k);
    const p = nodeToWorld(grid, i, j);
    const roll = random();
    if (Math.hypot(p.x - base.x, p.z - base.z) < padRadiusM * 1.5) continue;
    if (params.ore.some((o) => Math.hypot(p.x - o.x, p.z - o.z) < o.radiusM + 10)) continue;
    const onRidge = params.ridges.some((ridge) => ridgeHeight(ridge, p) > ridge.heightM * 0.15);
    if (roll < (onRidge ? params.ridgeBoulderDensity : params.boulderDensity)) obstacles[k] = 1;
  }

  return { params, field, base, obstacles, ore: params.ore };
}
