import { nodeCount, toIndex } from './grid';
import { nodeHeight, type HeightField } from './height-field';

export const RAD_TO_DEG = 180 / Math.PI;
export const DEG_TO_RAD = Math.PI / 180;

/** Grade (rise over run, e.g. 0.466) to angle in degrees (e.g. 25°). */
export const gradeToDeg = (grade: number) => Math.atan(grade) * RAD_TO_DEG;
/** Angle in degrees to grade (rise over run). */
export const degToGrade = (deg: number) => Math.tan(deg * DEG_TO_RAD);

/**
 * Per-node terrain gradient `(dh/dx, dh/dz)` and slope angle.
 *
 * The gradient is what makes costs direction dependent: driving along unit
 * heading `u`, the vehicle pitches by `atan(gradient · u)` and rolls by
 * `atan(|gradient × u|)`. The slope angle is the steepest of all headings.
 */
export interface SlopeField {
  readonly gradX: Float32Array;
  readonly gradZ: Float32Array;
  /** Steepest slope at the node in degrees. */
  readonly slopeDeg: Float32Array;
}

/** Central differences inside the grid, one-sided differences on its border. */
export function computeSlopeField(field: HeightField): SlopeField {
  const { grid } = field;
  const n = nodeCount(grid);
  const gradX = new Float32Array(n);
  const gradZ = new Float32Array(n);
  const slopeDeg = new Float32Array(n);

  for (let j = 0; j < grid.rows; j++) {
    const j0 = Math.max(0, j - 1);
    const j1 = Math.min(grid.rows - 1, j + 1);
    for (let i = 0; i < grid.cols; i++) {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(grid.cols - 1, i + 1);
      const gx = (nodeHeight(field, i1, j) - nodeHeight(field, i0, j)) / ((i1 - i0) * grid.cellSize);
      const gz = (nodeHeight(field, i, j1) - nodeHeight(field, i, j0)) / ((j1 - j0) * grid.cellSize);
      const index = toIndex(grid, i, j);
      gradX[index] = gx;
      gradZ[index] = gz;
      slopeDeg[index] = gradeToDeg(Math.hypot(gx, gz));
    }
  }
  return { gradX, gradZ, slopeDeg };
}
