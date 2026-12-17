import { NEIGHBOURS_8 } from './grid';
import type { HeightField } from './height-field';
import { degToGrade } from './slope';

export interface ThermalErosionOptions {
  /** Angle of repose: slopes steeper than this shed material downhill. */
  readonly talusDeg: number;
  readonly iterations: number;
  /** Share of the excess moved per iteration (0–0.5); smaller is smoother but slower. */
  readonly rate?: number;
  /** Nodes that must not change (e.g. a landing pad). */
  readonly frozen?: Uint8Array;
}

/**
 * Thermal erosion: wherever the drop to the steepest-descent neighbour
 * exceeds the angle of repose, part of the excess slides down. Sharp crests
 * get rounded, gully walls relax and debris piles up as fans at the foot of
 * the wall – the scree aprons that make a crater wall look weathered.
 *
 * Mutates `field.heights` in place and returns it.
 */
export function thermalErosion(field: HeightField, { talusDeg, iterations, rate = 0.25, frozen }: ThermalErosionOptions): HeightField {
  const { grid, heights } = field;
  const { cols, rows, cellSize } = grid;
  const talus = NEIGHBOURS_8.map(({ di, dj }) => degToGrade(talusDeg) * Math.hypot(di, dj) * cellSize);
  const offsets = NEIGHBOURS_8.map(({ di, dj }) => dj * cols + di);
  const delta = new Float32Array(heights.length);

  for (let iteration = 0; iteration < iterations; iteration++) {
    delta.fill(0);
    for (let j = 1; j < rows - 1; j++) {
      for (let i = 1; i < cols - 1; i++) {
        const n = j * cols + i;
        if (frozen?.[n]) continue;
        let best = -1;
        let excess = 0;
        for (let k = 0; k < 8; k++) {
          const e = heights[n] - heights[n + offsets[k]] - talus[k];
          if (e > excess) {
            excess = e;
            best = n + offsets[k];
          }
        }
        if (best < 0 || frozen?.[best]) continue;
        const moved = excess * rate;
        delta[n] -= moved;
        delta[best] += moved;
      }
    }
    for (let n = 0; n < heights.length; n++) heights[n] += delta[n];
  }
  return field;
}
