import type { OreDeposit } from './crater';
import { nodeCount, nodeToWorld, toCoord, worldToGrid, type GridSpec, type WorldPoint } from './grid';
import { valueNoise } from './noise';

/**
 * Ore on the ground, cell by cell: every grid node holds some kilograms of
 * one field, or nothing. Fields are irregular patches, richer in the middle,
 * patchy at the edge – they shrink visibly as harvesters scrape them.
 */
export interface OreCells {
  readonly grid: GridSpec;
  /** Ore left per node, kg. */
  readonly kg: Float32Array;
  /** Index into `fieldIds` per node, -1 = no ore. */
  readonly field: Int16Array;
  readonly fieldIds: string[];
  /** Ore left per field, kg (same order as `fieldIds`). */
  readonly totals: number[];
}

export function createOreCells(grid: GridSpec): OreCells {
  const n = nodeCount(grid);
  return { grid, kg: new Float32Array(n), field: new Int16Array(n).fill(-1), fieldIds: [], totals: [] };
}

/**
 * Lays out a field's ore as a patch of cells inside its disc: density falls
 * off towards the rim and is broken up by noise, then scaled so the cells
 * hold `tonnes` in total. Obstacle nodes get none. Same deposit, same seed,
 * same patch.
 */
export function addOreField(cells: OreCells, deposit: OreDeposit, options: { seed?: number; obstacles?: Uint8Array } = {}): void {
  const { grid } = cells;
  const seed = (options.seed ?? 1) + cells.fieldIds.length * 97;
  const index = cells.fieldIds.length;
  cells.fieldIds.push(deposit.id);
  const weights: { node: number; w: number }[] = [];
  for (let k = 0; k < cells.kg.length; k++) {
    if (options.obstacles?.[k] || cells.field[k] >= 0) continue;
    const { i, j } = toCoord(grid, k);
    const p = nodeToWorld(grid, i, j);
    const r = Math.hypot(p.x - deposit.x, p.z - deposit.z) / deposit.radiusM;
    if (r > 1) continue;
    const blob = 1 - r * r;
    const patchy = 0.55 + 0.45 * valueNoise(seed, p.x / 18, p.z / 18);
    const w = blob * patchy;
    if (w > 0.08) weights.push({ node: k, w });
  }
  const total = weights.reduce((sum, { w }) => sum + w, 0) || 1;
  for (const { node, w } of weights) {
    cells.kg[node] = (deposit.tonnes * 1000 * w) / total;
    cells.field[node] = index;
  }
  cells.totals.push(weights.length ? deposit.tonnes * 1000 : 0);
}

/** Below this a cell is scraped clean in one pass. */
const CLEAN_KG = 5;

/**
 * Scrapes ore of `fieldId` from the cell under `p` while driving `metres`
 * through it with a blade `swathM` wide: that strip's share of the cell, at
 * `efficiency`, never more than `maxKg`. Rich cells fill the bin faster.
 * @returns the kilograms taken.
 */
export function takeOre(
  cells: OreCells,
  fieldId: string,
  p: WorldPoint,
  metres: number,
  { swathM, efficiency, maxKg }: { swathM: number; efficiency: number; maxKg: number },
): number {
  const node = oreNodeAt(cells, p);
  const index = cells.fieldIds.indexOf(fieldId);
  if (node < 0 || index < 0 || cells.field[node] !== index || maxKg <= 0) return 0;
  const left = cells.kg[node];
  const share = Math.min(1, (metres * swathM * efficiency) / (cells.grid.cellSize * cells.grid.cellSize));
  let kg = left * share;
  if (left - kg < CLEAN_KG) kg = left;
  kg = Math.min(kg, maxKg);
  cells.kg[node] = left - kg;
  cells.totals[index] = Math.max(0, cells.totals[index] - kg);
  return kg;
}

/** Node holding the ore at `p`, or -1. */
export function oreNodeAt(cells: OreCells, p: WorldPoint): number {
  const { i, j } = worldToGrid(cells.grid, p);
  const ci = Math.round(i);
  const cj = Math.round(j);
  if (ci < 0 || cj < 0 || ci >= cells.grid.cols || cj >= cells.grid.rows) return -1;
  return cj * cells.grid.cols + ci;
}

/** Ore left in a field, kg; 0 for an unknown field. */
export function oreRemaining(cells: OreCells, fieldId: string): number {
  return cells.totals[cells.fieldIds.indexOf(fieldId)] ?? 0;
}

/** Below this a field counts as exhausted: what is left is dust in scraped cells. */
export const FIELD_EMPTY_KG = 20;
