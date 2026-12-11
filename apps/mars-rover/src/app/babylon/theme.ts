import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';
import type { Rgba } from './map-meshes';

/**
 * Babylon counterpart of the CSS design tokens in styles.scss.
 * WebGL cannot read CSS custom properties, so the values are mirrored here.
 */
const hex = (value: string, alpha = 1): Rgba => {
  const n = Number.parseInt(value.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, alpha];
};

export const sceneTheme = {
  /** --mr-bg */
  clear: hex('#07090c'),
  /** Mars dust for the ground plane. */
  ground: hex('#4a2a1c'),
  /** --mr-warn: nodes at rest (same as the SVG previews). */
  node: hex('#f4d35e'),
  /** --mr-accent: edges at rest. */
  edge: hex('#48d7c2'),
  hover: hex('#ffffff'),
  /** --mr-mars: selection / drive target. */
  selected: hex('#e0703a'),
  rover: hex('#d7fffa'),
  roverNose: hex('#e0703a'),
} as const;

/** RGB triple of a theme colour, optionally scaled (e.g. for emissive glow). */
export const rgb = ([r, g, b]: Rgba, scale = 1): [number, number, number] => [r * scale, g * scale, b * scale];

/** Background and the shared material of map nodes/edges (lit + slight self-glow). */
export function applySceneTheme(scene: Scene, mapMaterial: StandardMaterial) {
  scene.clearColor.set(...sceneTheme.clear);
  mapMaterial.backFaceCulling = false;
  mapMaterial.emissiveColor.set(0.35, 0.35, 0.35);
  mapMaterial.specularColor.set(0, 0, 0);
}

export function groundMaterial(scene: Scene) {
  const material = new StandardMaterial('ground', scene);
  material.diffuseColor.set(...rgb(sceneTheme.ground));
  material.specularColor.set(0, 0, 0);
  return material;
}
