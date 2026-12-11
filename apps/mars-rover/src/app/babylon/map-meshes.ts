import type { Material } from '@babylonjs/core/Materials/material';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import { ImportMeshAsync } from '@babylonjs/core/Loading/sceneLoader';
import '@babylonjs/loaders/glTF';
import { StaticObjectsMapGltfNames } from '@mars-rover/mars-rover-shared';
import { fetchIndexMaps, type IndexMaps } from '../static-objects/index-maps';
import { staticObjectsMapUrl } from '../static-objects/static-objects.urls';
import { sceneTheme } from './theme';

export type MapElementType = 'node' | 'edge';
export type Rgba = readonly [number, number, number, number];


/** One thin-instanced mesh of the map (all nodes or all edges) plus its per-instance colours. */
export class MapLayer {
  private readonly colors: Float32Array;

  constructor(
    readonly mesh: Mesh,
    readonly indices: IndexMaps,
    /** Colour of instances at rest. */
    readonly restColor: Rgba,
  ) {
    this.colors = new Float32Array(mesh.thinInstanceCount * 4);
    for (let i = 0; i < mesh.thinInstanceCount; i++) this.colors.set(restColor, i * 4);
    mesh.thinInstanceSetBuffer('color', this.colors, 4, false);
  }

  /** Stable id of the thin instance hit by a pick, if any. */
  stableIndexAt(thinInstanceIndex: number | undefined) {
    return thinInstanceIndex === undefined ? undefined : this.indices.thinToStable.get(thinInstanceIndex);
  }

  /** Sets an instance colour; defaults to the layer's resting colour. */
  setColor(stableIndex: string, color: Rgba = this.restColor) {
    const index = this.indices.stableToThin.get(stableIndex);
    if (index === undefined) return;
    this.colors.set(color, index * 4);
    this.mesh.thinInstanceBufferUpdated('color');
  }

  dispose() {
    this.mesh.dispose();
  }
}

export interface MapMeshes {
  nodes: MapLayer | null;
  edges: MapLayer | null;
  /** Which layer a picked mesh belongs to. */
  typeOf(mesh: AbstractMesh | null | undefined): MapElementType | null;
  layer(type: MapElementType): MapLayer | null;
  dispose(): void;
}

let revision = 0;

/** Loads the map GLB and its index maps into `scene`. */
export async function loadMapMeshes(scene: Scene, staticObjectsId: string, material: Material): Promise<MapMeshes> {
  const [result, indexMaps] = await Promise.all([
    ImportMeshAsync(`${staticObjectsMapUrl(staticObjectsId)}?rev=${revision++}`, scene, { pluginExtension: '.glb' }),
    fetchIndexMaps(staticObjectsId),
  ]);

  const find = (name: string) => result.meshes.find((mesh) => mesh.name === name) as Mesh | undefined;
  const setup = (mesh: Mesh | undefined, indices: IndexMaps, restColor: Rgba) => {
    if (!mesh) return null;
    mesh.material = material;
    mesh.isPickable = true; // glTF loader imports meshes as non-pickable
    mesh.thinInstanceEnablePicking = true;
    return new MapLayer(mesh, indices, restColor);
  };

  const root = find(StaticObjectsMapGltfNames.root);
  const nodes = setup(find(StaticObjectsMapGltfNames.nodeNode), indexMaps.nodes, sceneTheme.node);
  const edges = setup(find(StaticObjectsMapGltfNames.edgeNode), indexMaps.edges, sceneTheme.edge);

  return {
    nodes,
    edges,
    typeOf: (mesh) => (mesh && mesh === nodes?.mesh ? 'node' : mesh && mesh === edges?.mesh ? 'edge' : null),
    layer: (type) => (type === 'node' ? nodes : edges),
    dispose() {
      nodes?.dispose();
      edges?.dispose();
      root?.dispose();
    },
  };
}
