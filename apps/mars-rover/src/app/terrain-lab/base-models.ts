import { ImportMeshAsync } from '@babylonjs/core/Loading/sceneLoader';
import '@babylonjs/loaders/glTF';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { BuildingKind } from '@mars-rover/sim';
import { heightAt, type HeightField, type WorldPoint } from '@mars-rover/terrain';

/** Model files under /models (built by tools/assets). */
export const modelUrls: Record<BuildingKind | 'harvester', string> = {
  lander: '/models/lander.glb',
  refinery: '/models/refinery.glb',
  solar: '/models/solar.glb',
  battery: '/models/battery.glb',
  landingPad: '/models/landing-pad.glb',
  harvester: '/models/harvester.glb',
};

/**
 * Loads a model so that its asset frame (Blender: x, y horizontal, z up) lines
 * up with the map: asset (x, y, z) → scene (x, z, y), the convention of
 * `toWorld()` in `@mars-rover/sim`. The glTF loader's own root turns the model
 * half-way round for Babylon's left-handed scene; replacing that with a plain
 * z-mirror maps glTF (x, y, −y_blender) straight onto it.
 *
 * @returns a holder node; place it with `position` and `rotation.y = -yaw`.
 */
export async function loadModel(scene: Scene, kind: keyof typeof modelUrls, name: string = kind): Promise<TransformNode> {
  const { meshes } = await ImportMeshAsync(modelUrls[kind], scene);
  const holder = new TransformNode(name, scene);
  const root = meshes[0];
  root.rotationQuaternion = Quaternion.Identity();
  root.scaling.set(1, 1, -1);
  root.parent = holder;
  for (const mesh of meshes) mesh.isPickable = false;
  return holder;
}

/** Sets a node on the ground at `at`, turned by `yaw` (radians from +x towards +z). */
export function placeOnGround(node: TransformNode, field: HeightField, at: WorldPoint, yaw: number) {
  node.position.set(at.x, heightAt(field, at), at.z);
  node.rotationQuaternion = null;
  node.rotation.set(0, -yaw, 0);
}

/**
 * Rotation for a vehicle at `at` facing `heading` that sits flat on the
 * ground: forward and left follow the slope, up is the terrain normal.
 */
export function vehicleRotation(field: HeightField, at: WorldPoint, heading: number, wheelbaseM = 3): Quaternion {
  const h = (dx: number, dz: number) => heightAt(field, { x: at.x + dx, z: at.z + dz });
  const d = wheelbaseM / 2;
  const up = new Vector3(h(-d, 0) - h(d, 0), 2 * d, h(0, -d) - h(0, d)).normalize();
  const flatForward = new Vector3(Math.cos(heading), 0, Math.sin(heading));
  const forward = flatForward.subtract(up.scale(Vector3.Dot(flatForward, up))).normalize();
  const left = Vector3.Cross(forward, up).normalize();
  return Quaternion.RotationQuaternionFromAxis(forward, up, left);
}
