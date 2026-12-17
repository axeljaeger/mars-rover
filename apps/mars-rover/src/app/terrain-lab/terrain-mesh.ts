import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { degToGrade, gradeToDeg, heightRange, toIndex, type Costmap } from '@mars-rover/terrain';

export type Rgb = readonly [number, number, number];

/** Slope classes relative to the vehicle's limits, as painted on the terrain. */
export const slopeColors = {
  /** Can be driven in any direction. */
  free: [0.62, 0.42, 0.3] as Rgb,
  /** Too steep head-on, drivable only on a diagonal traverse. */
  traverse: [0.95, 0.7, 0.2] as Rgb,
  /** Too steep in every direction. */
  blocked: [0.75, 0.12, 0.1] as Rgb,
};

/**
 * Steepest slope that can still be traversed somewhere between head-on (pitch)
 * and along the contour (roll): pitch and roll grades add up like vector components.
 */
export const traversableSlopeDeg = ({ maxPitchDeg, maxRollDeg }: Costmap['vehicle']) =>
  gradeToDeg(Math.hypot(degToGrade(maxPitchDeg), degToGrade(maxRollDeg)));

/** Height field as one lit mesh, vertex-coloured by slope class and shaded by height. */
export function createTerrainMesh(scene: Scene, costmap: Costmap): Mesh {
  const { grid, heights } = costmap.field;
  const { cols, rows, cellSize, originX, originZ } = grid;
  const positions = new Float32Array(cols * rows * 3);
  const colors = new Float32Array(cols * rows * 4);
  const indices = new Uint32Array((cols - 1) * (rows - 1) * 6);
  const { min, max } = heightRange(costmap.field);
  const traverseLimit = traversableSlopeDeg(costmap.vehicle);

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const n = toIndex(grid, i, j);
      positions.set([originX + i * cellSize, heights[n], originZ + j * cellSize], n * 3);
      const slope = costmap.slopeDeg[n];
      const tint =
        slope > traverseLimit ? slopeColors.blocked : slope > costmap.vehicle.maxPitchDeg ? slopeColors.traverse : slopeColors.free;
      const shade = 0.55 + 0.45 * ((heights[n] - min) / (max - min || 1));
      colors.set([tint[0] * shade, tint[1] * shade, tint[2] * shade, 1], n * 4);
    }
  }

  let k = 0;
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = toIndex(grid, i, j);
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.set([a, b, c, b, d, c], k);
      k += 6;
    }
  }

  const normals = new Float32Array(positions.length);
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.colors = colors;

  const mesh = new Mesh('terrain', scene);
  data.applyToMesh(mesh);
  return mesh;
}
