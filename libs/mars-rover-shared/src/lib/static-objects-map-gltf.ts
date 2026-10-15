export const StaticObjectsMapGltfNames = {
  root: '__root__',
  nodeMesh: 'node_mesh',
  nodeNode: 'node_node',
  edgeMesh: 'edge_mesh',
  edgeNode: 'edge_node',
} as const;

export type StaticObjectsMapGltfName =
  (typeof StaticObjectsMapGltfNames)[keyof typeof StaticObjectsMapGltfNames];
