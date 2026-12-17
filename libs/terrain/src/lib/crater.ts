import { z } from 'zod';
import { GridSpecSchema, type WorldPoint } from './grid';
import { createHeightField, type HeightField } from './height-field';
import { fractalNoise, seededRandom } from './noise';

/**
 * Parameters of the procedural crater map. Defaults give the "Krater" mission:
 * a ~1.5 km simple crater whose wall is too steep to climb head-on, iron ore
 * on its floor and the landed ship outside the rim.
 */
export const CraterParamsSchema = z
  .object({
    seed: z.int().default(7),
    sizeM: z.number().min(200).max(8000).default(2000).describe('Edge length of the square map'),
    cellSize: z.number().min(1).max(50).default(5).describe('Grid resolution in metres'),
    diameterM: z.number().positive().default(1500).describe('Rim crest diameter'),
    floorDiameterM: z.number().positive().default(600).describe('Diameter of the flat crater floor'),
    depthM: z.number().positive().default(140).describe('Floor depth below the surrounding plain'),
    rimHeightM: z.number().min(0).default(40).describe('Rim crest height above the plain'),
    rimIrregularity: z.number().min(0).max(0.2).default(0.04).describe('Relative wobble of the rim radius'),
    roughnessM: z.number().min(0).default(2).describe('Amplitude of small-scale bumps'),
    oreDeposits: z.int().min(0).max(20).default(4),
    baseDistanceM: z.number().positive().default(900).describe('Distance of the landing pad from the crater centre'),
    padRadiusM: z.number().positive().default(35).describe('Radius of the levelled landing pad'),
  })
  .refine((p) => p.floorDiameterM < p.diameterM, { message: 'floor must be smaller than the rim', path: ['floorDiameterM'] })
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
  readonly ore: readonly OreDeposit[];
}

const smoothstep = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/**
 * Radial crater profile (height in metres at distance `r` from the centre),
 * before noise:
 *
 * - flat floor at `-depth` out to the floor radius,
 * - a smoothstep wall up to the rim crest; its steepest part (mid-wall) has
 *   grade `1.5 · (depth + rim) / wallWidth` – with the defaults ≈ 31°,
 * - outside the rim an ejecta blanket falling off with `(R / r)³`.
 */
export function craterProfile(params: CraterParams, r: number, rimRadius = params.diameterM / 2): number {
  const floorRadius = params.floorDiameterM / 2;
  if (r >= rimRadius) return params.rimHeightM * (rimRadius / r) ** 3;
  const t = (r - floorRadius) / (rimRadius - floorRadius);
  return -params.depthM + (params.depthM + params.rimHeightM) * smoothstep(t);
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
  const floorRadius = params.floorDiameterM / 2;

  const baseAngle = random() * 2 * Math.PI;
  const base = { x: Math.cos(baseAngle) * params.baseDistanceM, z: Math.sin(baseAngle) * params.baseDistanceM };

  const ground = (x: number, z: number) => {
    const r = Math.hypot(x, z);
    const angle = Math.atan2(z, x);
    // Rim wobble: a few lobes, so the wall is not perfectly round.
    const wobble = 1 + params.rimIrregularity * fractalNoise(params.seed + 11, Math.cos(angle) * 2 + 5, Math.sin(angle) * 2 + 5, 3);
    const profile = craterProfile(params, r, rimRadius * wobble);
    // Bumps fade out on the floor so ore sites stay drivable.
    const bumps = params.roughnessM * fractalNoise(params.seed + 23, x / 120, z / 120, 4);
    const floorCalm = smoothstep((r - floorRadius * 0.6) / (floorRadius * 0.6));
    return profile + bumps * (0.3 + 0.7 * floorCalm);
  };

  const padHeight = ground(base.x, base.z);
  const field = createHeightField(grid, (x, z) => {
    const h = ground(x, z);
    const d = Math.hypot(x - base.x, z - base.z);
    const blend = smoothstep((d - params.padRadiusM) / params.padRadiusM);
    return padHeight + (h - padHeight) * blend;
  });

  const ore: OreDeposit[] = [];
  for (let n = 0; n < params.oreDeposits; n++) {
    const angle = baseAngle + Math.PI + ((n - (params.oreDeposits - 1) / 2) * 2 * Math.PI) / Math.max(params.oreDeposits, 3) / 1.5;
    const r = floorRadius * (0.25 + 0.45 * random());
    ore.push({
      id: `ore-${n + 1}`,
      x: Math.round(Math.cos(angle) * r),
      z: Math.round(Math.sin(angle) * r),
      tonnes: Math.round(20 + 40 * random()),
    });
  }

  return { params, field, center: { x: 0, z: 0 }, base, ore };
}
