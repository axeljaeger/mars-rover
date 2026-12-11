import { Accessor, Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshGPUInstancing } from '@gltf-transform/extensions';
import { StaticObjectsMapGltfNames } from '@mars-rover/mars-rover-shared';
import { staticBox, staticBoxIndices, staticOctahedron, staticOctahedronIndices } from './map-geometry';
import { resolveEdges, type MapEdge, type MapNode } from './map-graph';

/** Lift edges slightly above the ground to avoid z-fighting. */
const EDGE_ELEVATION = 0.005;

/**
 * Builds the map as GLB: one GPU-instanced octahedron per node and one
 * stretched box per edge (EXT_mesh_gpu_instancing). Map (x, y) becomes glTF (x, 0, y).
 */
export async function buildMapGlb(nodes: readonly MapNode[], edges: readonly MapEdge[]): Promise<Uint8Array> {
  const document = new Document();
  const buffer = document.createBuffer();
  const instancing = document.createExtension(EXTMeshGPUInstancing).setRequired(false);
  const scene = document.createScene();

  const createMesh = (name: string, target: 'node' | 'edge', positions: number[], indices: number[]) => {
    const primitive = document
      .createPrimitive()
      .setAttribute('POSITION', document.createAccessor().setArray(new Float32Array(positions)).setType(Accessor.Type.VEC3))
      .setIndices(document.createAccessor().setArray(new Uint32Array(indices)).setType(Accessor.Type.SCALAR));
    return document.createMesh(name).addPrimitive(primitive).setExtras({ target });
  };

  const instanceAttribute = (name: string, type: 'VEC3' | 'VEC4', values: number[]) =>
    document.createAccessor(name).setType(type).setArray(new Float32Array(values)).setBuffer(buffer);

  // Nodes
  const nodeInstances = instancing
    .createInstancedMesh()
    .setAttribute('TRANSLATION', instanceAttribute('node_translation', 'VEC3', nodes.flatMap(({ x, y }) => [x, 0, y])));
  scene.addChild(
    document
      .createNode(StaticObjectsMapGltfNames.nodeNode)
      .setMesh(createMesh(StaticObjectsMapGltfNames.nodeMesh, 'node', staticOctahedron, staticOctahedronIndices))
      .setExtension('EXT_mesh_gpu_instancing', nodeInstances),
  );

  // Edges
  const resolved = resolveEdges(nodes, edges);
  if (resolved.length > 0) {
    const translations: number[] = [];
    const rotations: number[] = [];
    const scales: number[] = [];

    for (const { from, to } of resolved) {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const theta = Math.atan2(dx, dy); // rotation around the up axis
      translations.push((from.x + to.x) / 2, EDGE_ELEVATION, (from.y + to.y) / 2);
      rotations.push(0, Math.sin(theta / 2), 0, Math.cos(theta / 2));
      scales.push(1, 1, Math.hypot(dx, dy) || 0.001);
    }

    const edgeInstances = instancing
      .createInstancedMesh()
      .setAttribute('TRANSLATION', instanceAttribute('edge_translation', 'VEC3', translations))
      .setAttribute('ROTATION', instanceAttribute('edge_rotation', 'VEC4', rotations))
      .setAttribute('SCALE', instanceAttribute('edge_scale', 'VEC3', scales));

    scene.addChild(
      document
        .createNode(StaticObjectsMapGltfNames.edgeNode)
        .setMesh(createMesh(StaticObjectsMapGltfNames.edgeMesh, 'edge', staticBox, staticBoxIndices))
        .setExtension('EXT_mesh_gpu_instancing', edgeInstances),
    );
  }

  return new NodeIO().registerExtensions([EXTMeshGPUInstancing]).writeBinary(document);
}
