import mongoose, { Types, type Connection, type Model } from 'mongoose';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { StaticObjects, Node, Edge } from './schemas/static-objects.schema';
import type { CreateStaticObjectsDto } from './dto/create-static-objects.dto';
import { StaticObjectsDto } from './dto/static-objects.dto';
import { toStaticObjectsDto } from './static-objects.mapper';
import { NodeIndexMapDto } from './dto/node-index-map.dto';
import { EdgeIndexMapDto } from './dto/edge-index-map.dto';

import { Accessor, Document as GLTFDocument, NodeIO } from '@gltf-transform/core';
import { EXTMeshGPUInstancing } from '@gltf-transform/extensions';
import { StaticObjectsMapGltfNames } from '@mars-rover/mars-rover-shared';

import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

type FileKind = 'driveways' | 'staticObjectsPreviews';

// Octahedron vertices (20% scale) for Nodes
const staticOctahedron = [
  0.2, 0, 0,    // 0
  -0.2, 0, 0,   // 1
  0, 0.2, 0,    // 2
  0, -0.2, 0,   // 3
  0, 0, 0.2,    // 4
  0, 0, -0.2    // 5
];

// Octahedron face indices (8 triangular faces)
const staticOctahedronIndices = [
  0, 2, 4,  // top-front-right
  0, 4, 3,  // bottom-front-right
  0, 3, 5,  // bottom-back-right
  0, 5, 2,  // top-back-right
  1, 4, 2,  // top-front-left
  1, 3, 4,  // bottom-front-left
  1, 5, 3,  // bottom-back-left
  1, 2, 5   // top-back-left
];

// Box vertices (Width=0.15, Height=0.03, Length=1.0) for Edges
const staticBox = [
  -0.075, -0.015, 0.5,
   0.075, -0.015, 0.5,
   0.075,  0.015, 0.5,
  -0.075,  0.015, 0.5,
  
  -0.075, -0.015, -0.5,
  -0.075,  0.015, -0.5,
   0.075,  0.015, -0.5,
   0.075, -0.015, -0.5,
  
  -0.075,  0.015, -0.5,
  -0.075,  0.015, 0.5,
   0.075,  0.015, 0.5,
   0.075,  0.015, -0.5,
  
  -0.075, -0.015, -0.5,
   0.075, -0.015, -0.5,
   0.075, -0.015, 0.5,
  -0.075, -0.015, 0.5,
  
   0.075, -0.015, -0.5,
   0.075,  0.015, -0.5,
   0.075,  0.015, 0.5,
   0.075, -0.015, 0.5,
  
  -0.075, -0.015, -0.5,
  -0.075, -0.015, 0.5,
  -0.075,  0.015, 0.5,
  -0.075,  0.015, -0.5,
];

const staticBoxIndices = [
  0, 1, 2,   0, 2, 3,       // Front
  4, 5, 6,   4, 6, 7,       // Back
  8, 9, 10,  8, 10, 11,     // Top
  12, 13, 14, 12, 14, 15,   // Bottom
  16, 17, 18, 16, 18, 19,   // Right
  20, 21, 22, 20, 22, 23    // Left
];

@Injectable()
export class StaticObjectsService {
  private buckets: Record<FileKind, mongoose.mongo.GridFSBucket>;

  constructor(
    @InjectConnection() private connection: Connection,
    @InjectModel(StaticObjects.name) private staticObjectsModel: Model<StaticObjects>
  ) {
    const db = this.connection.db;
    if (!db) {
      throw new Error('MongoDB connection is not initialized');
    }

    this.buckets = {
      driveways: new mongoose.mongo.GridFSBucket(db, { bucketName: 'driveways' }),
      staticObjectsPreviews: new mongoose.mongo.GridFSBucket(db, { bucketName: 'staticObjectsPreviews' }),
    };
  }

  async delete(id: string): Promise<StaticObjectsDto> {
    const doc = await this.staticObjectsModel.findByIdAndDelete(id).exec();

    if (!doc) {
      throw new Error('StaticObjects not found');
    }

    const _id = this.toObjectId(id);
    await Promise.all(Object.values(this.buckets).map((bucket) => bucket.delete(_id).catch(() => undefined)));

    return toStaticObjectsDto(doc);
  }

  async rename(id: string, name: string): Promise<StaticObjectsDto> {
    const doc = await this.staticObjectsModel.findByIdAndUpdate(
      id,
      { name },
      { returnDocument: 'after' },
    ).exec();

    if (!doc) {
      throw new Error('StaticObjects not found');
    }

    return toStaticObjectsDto(doc);
  }

  async create(createDto: CreateStaticObjectsDto): Promise<StaticObjectsDto> {
    const createdDoc = new this.staticObjectsModel(createDto);
    const doc = await createdDoc.save();
    await this.rebuildStaticObjectsAssets(doc.id, doc);
    return toStaticObjectsDto(doc);
  }

  async findAll(): Promise<StaticObjectsDto[]> {
    const docs = await this.staticObjectsModel.find().exec();
    return docs.map(toStaticObjectsDto);
  }

  async find(id: string): Promise<StaticObjectsDto | null> {
    const doc = await this.staticObjectsModel.findById(id).exec();
    return doc ? toStaticObjectsDto(doc) : null;
  }

  private toObjectId(docId: string): mongoose.mongo.ObjectId {
    if (!Types.ObjectId.isValid(docId)) throw new BadRequestException('Invalid docId');
    return new mongoose.mongo.ObjectId(docId);
  }

  private async findStaticObjectsOrThrow(docId: string) {
    const doc = await this.staticObjectsModel.findById(docId).exec();
    if (!doc) {
      throw new NotFoundException('StaticObjects not found');
    }
    return doc;
  }

  private async ensureStableNodeIndices(docId: string, doc: StaticObjects & { save: () => Promise<unknown> }) {
    let changed = false;

    for (const node of doc.nodes ?? []) {
      if (!node.stableIndex) {
        node.stableIndex = new Types.ObjectId().toString();
        changed = true;
      }
    }

    for (const edge of doc.edges ?? []) {
      if (!edge.stableIndex) {
        edge.stableIndex = new Types.ObjectId().toString();
        changed = true;
      }
    }

    if (changed) {
      await doc.save();
      await this.rebuildStaticObjectsAssets(docId, doc);
    }
  }

  private async storeBuffer(bucket: mongoose.mongo.GridFSBucket, id: mongoose.mongo.ObjectId, filename: string, buffer: Buffer) {
    await bucket.delete(id).catch(() => undefined);
    await pipeline(Readable.from(buffer), bucket.openUploadStreamWithId(id, filename));
  }

  private async rebuildStaticObjectsAssets(docId: string, doc: StaticObjects) {
    await this.rebuildStaticObjectsMap(docId, doc);
    await this.rebuildStaticObjectsPreview(docId, doc);
  }

  private async rebuildStaticObjectsMap(docId: string, doc: StaticObjects) {
    // Regenerate GLB
    const document = new GLTFDocument();
    const buffer = document.createBuffer();

    // 1. Add Nodes (Octahedrons)
    const nodePosition = document
      .createAccessor()
      .setArray(new Float32Array(staticOctahedron))
      .setType(Accessor.Type.VEC3);

    const nodeFaceIndexBuffer = document
      .createAccessor()
      .setArray(new Uint32Array(staticOctahedronIndices))
      .setType(Accessor.Type.SCALAR);

    const nodeFacesPrimitive = document
      .createPrimitive()
      .setAttribute('POSITION', nodePosition)
      .setIndices(nodeFaceIndexBuffer);

    const nodeMesh = document.createMesh();
    nodeMesh.addPrimitive(nodeFacesPrimitive);
    nodeMesh.setName(StaticObjectsMapGltfNames.nodeMesh);
    nodeMesh.setExtras({ target: 'node' });

    const nodeTranslations = document.createAccessor('node_translation')
      .setType(Accessor.Type.VEC3)
      .setArray(new Float32Array((doc.nodes ?? []).flatMap(({ x, y }) => [x, 0, y]) || []))
      .setBuffer(buffer);

    const ext = document.createExtension(EXTMeshGPUInstancing).setRequired(false);
    const nodeInstancedMesh = ext.createInstancedMesh()
      .setAttribute('TRANSLATION', nodeTranslations);

    const nodeNode = document.createNode()
      .setMesh(nodeMesh)
      .setName(StaticObjectsMapGltfNames.nodeNode)
      .setExtension('EXT_mesh_gpu_instancing', nodeInstancedMesh);

    const gltfScene = document.createScene();
    gltfScene.addChild(nodeNode);

    // 2. Add Edges (Instanced Boxes)
    const validEdges = (doc.edges ?? []).filter(e => {
      const fromNode = (doc.nodes ?? []).find(n => n.stableIndex === e.from);
      const toNode = (doc.nodes ?? []).find(n => n.stableIndex === e.to);
      return fromNode && toNode;
    });

    if (validEdges.length > 0) {
      const edgePosition = document
        .createAccessor()
        .setArray(new Float32Array(staticBox))
        .setType(Accessor.Type.VEC3);

      const edgeFaceIndexBuffer = document
        .createAccessor()
        .setArray(new Uint32Array(staticBoxIndices))
        .setType(Accessor.Type.SCALAR);

      const edgeFacesPrimitive = document
        .createPrimitive()
        .setAttribute('POSITION', edgePosition)
        .setIndices(edgeFaceIndexBuffer);

      const edgeMesh = document.createMesh();
      edgeMesh.addPrimitive(edgeFacesPrimitive);
      edgeMesh.setName(StaticObjectsMapGltfNames.edgeMesh);
      edgeMesh.setExtras({ target: 'edge' });

      const edgeTranslationsArray: number[] = [];
      const edgeRotationsArray: number[] = [];
      const edgeScalesArray: number[] = [];

      for (const edge of validEdges) {
        const fromNode = (doc.nodes ?? []).find(n => n.stableIndex === edge.from)!;
        const toNode = (doc.nodes ?? []).find(n => n.stableIndex === edge.to)!;

        const dx = toNode.x - fromNode.x;
        const dy = toNode.y - fromNode.y;
        const L = Math.sqrt(dx * dx + dy * dy) || 0.001;

        const cx = (fromNode.x + toNode.x) / 2;
        const cy = 0.005; // Elevated to avoid z-fighting
        const cz = (fromNode.y + toNode.y) / 2;

        const theta = Math.atan2(dx, dy);
        const qx = 0;
        const qy = Math.sin(theta / 2);
        const qz = 0;
        const qw = Math.cos(theta / 2);

        edgeTranslationsArray.push(cx, cy, cz);
        edgeRotationsArray.push(qx, qy, qz, qw);
        edgeScalesArray.push(1, 1, L);
      }

      const edgeTranslations = document.createAccessor('edge_translation')
        .setType(Accessor.Type.VEC3)
        .setArray(new Float32Array(edgeTranslationsArray))
        .setBuffer(buffer);

      const edgeRotations = document.createAccessor('edge_rotation')
        .setType(Accessor.Type.VEC4)
        .setArray(new Float32Array(edgeRotationsArray))
        .setBuffer(buffer);

      const edgeScales = document.createAccessor('edge_scale')
        .setType(Accessor.Type.VEC3)
        .setArray(new Float32Array(edgeScalesArray))
        .setBuffer(buffer);

      const edgeInstancedMesh = ext.createInstancedMesh()
        .setAttribute('TRANSLATION', edgeTranslations)
        .setAttribute('ROTATION', edgeRotations)
        .setAttribute('SCALE', edgeScales);

      const edgeNode = document.createNode()
        .setMesh(edgeMesh)
        .setName(StaticObjectsMapGltfNames.edgeNode)
        .setExtension('EXT_mesh_gpu_instancing', edgeInstancedMesh);

      gltfScene.addChild(edgeNode);
    }

    const io = new NodeIO().registerExtensions([EXTMeshGPUInstancing]);
    const glb = await io.writeBinary(document);

    const bucket = this.buckets['driveways'];
    const _id = this.toObjectId(docId);

    const buf = Buffer.from(glb.buffer, glb.byteOffset, glb.byteLength);

    await this.storeBuffer(bucket, _id, 'model.glb', buf);
  }

  private buildStaticObjectsPreviewSvg(doc: StaticObjects): string {
    const width = 240;
    const height = 160;
    const padding = 24;
    const nodes = doc.nodes ?? [];
    const edges = doc.edges ?? [];
    
    if (nodes.length === 0) {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Map preview">
  <defs>
    <linearGradient id="terrain" x1="0" x2="1" y1="0" y2="1">
      <stop offset="0" stop-color="#3a251f"/>
      <stop offset="0.52" stop-color="#6d3c2e"/>
      <stop offset="1" stop-color="#1c2d34"/>
    </linearGradient>
    <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse">
      <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#d7fffa" stroke-opacity=".1" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="${width}" height="${height}" fill="#11171a"/>
  <rect width="${width}" height="${height}" fill="url(#terrain)" opacity=".72"/>
  <rect width="${width}" height="${height}" fill="url(#grid)"/>
  <circle cx="120" cy="80" r="8" fill="#48d7c2" opacity=".55"/>
  <text x="120" y="104" text-anchor="middle" fill="#d7fffa" font-family="monospace" font-size="10">NO NODES</text>
</svg>`;
    }

    const xs = nodes.map(({ x }) => x);
    const ys = nodes.map(({ y }) => y);
    const minX = Math.min(...xs, 0);
    const maxX = Math.max(...xs, 0);
    const minY = Math.min(...ys, 0);
    const maxY = Math.max(...ys, 0);
    const spanX = Math.max(maxX - minX, 1);
    const spanY = Math.max(maxY - minY, 1);
    const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY);
    const contentWidth = spanX * scale;
    const contentHeight = spanY * scale;
    const offsetX = (width - contentWidth) / 2;
    const offsetY = (height - contentHeight) / 2;

    const project = ({ x, y }: Node) => ({
      x: offsetX + (x - minX) * scale,
      y: height - (offsetY + (y - minY) * scale),
    });

    const nodePoints = new Map<string, { x: number, y: number }>();
    nodes.forEach(node => {
      nodePoints.set(node.stableIndex, project(node));
    });

    // Draw edges
    let edgesSvg = '';
    for (const edge of edges) {
      const p1 = nodePoints.get(edge.from);
      const p2 = nodePoints.get(edge.to);
      if (p1 && p2) {
        edgesSvg += `<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="#48d7c2" stroke-width="3" stroke-linecap="round" opacity="0.82" />`;
      }
    }

    // Draw nodes
    const circles = nodes.map((node, index) => {
      const pt = nodePoints.get(node.stableIndex);
      if (!pt) return '';
      return `
    <g>
      <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="7" fill="#f4d35e" stroke="#11171a" stroke-width="3"/>
      <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="12" fill="none" stroke="#48d7c2" stroke-opacity=".28" stroke-width="2"/>
      <text x="${pt.x.toFixed(1)}" y="${(pt.y - 14).toFixed(1)}" text-anchor="middle" fill="#d7fffa" font-family="monospace" font-size="9">${index + 1}</text>
    </g>`;
    }).join('');

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Map preview">
  <defs>
    <linearGradient id="terrain" x1="0" x2="1" y1="0" y2="1">
      <stop offset="0" stop-color="#3a251f"/>
      <stop offset="0.52" stop-color="#6d3c2e"/>
      <stop offset="1" stop-color="#1c2d34"/>
    </linearGradient>
    <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse">
      <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#d7fffa" stroke-opacity=".1" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="${width}" height="${height}" fill="#11171a"/>
  <rect width="${width}" height="${height}" fill="url(#terrain)" opacity=".72"/>
  <rect width="${width}" height="${height}" fill="url(#grid)"/>
  <path d="M0 38c42-19 67 7 101-7 35-15 64-15 101 5 18 10 30 7 38-2v126H0Z" fill="#1f3035" opacity=".36"/>
  ${edgesSvg}
  ${circles}
</svg>`;
  }

  private async rebuildStaticObjectsPreview(docId: string, doc: StaticObjects) {
    const bucket = this.buckets['staticObjectsPreviews'];
    const _id = this.toObjectId(docId);
    const svg = this.buildStaticObjectsPreviewSvg(doc);
    await this.storeBuffer(bucket, _id, 'preview.svg', Buffer.from(svg, 'utf8'));
  }

  async getStaticObjectsMap(docId: string) {
    const doc = await this.findStaticObjectsOrThrow(docId);
    await this.ensureStableNodeIndices(docId, doc as StaticObjects & { save: () => Promise<unknown> });

    const bucket = this.buckets['driveways'];
    const _id = this.toObjectId(docId);

    const found = await bucket.find({ _id }).limit(1).toArray();
    if (!found.length) throw new NotFoundException('File not found');

    return { info: found[0], stream: bucket.openDownloadStream(_id) };
  }

  async getStaticObjectsPreview(docId: string) {
    const doc = await this.findStaticObjectsOrThrow(docId);
    await this.ensureStableNodeIndices(docId, doc as StaticObjects & { save: () => Promise<unknown> });

    const bucket = this.buckets['staticObjectsPreviews'];
    const _id = this.toObjectId(docId);

    let found = await bucket.find({ _id }).limit(1).toArray();
    if (!found.length) {
      await this.rebuildStaticObjectsPreview(docId, doc);
      found = await bucket.find({ _id }).limit(1).toArray();
    }

    if (!found.length) throw new NotFoundException('File not found');

    return { info: found[0], stream: bucket.openDownloadStream(_id) };
  }

  async getNodeIndexMap(docId: string): Promise<NodeIndexMapDto[]> {
    const doc = await this.findStaticObjectsOrThrow(docId);
    await this.ensureStableNodeIndices(docId, doc as StaticObjects & { save: () => Promise<unknown> });

    return (doc.nodes ?? []).map((node, thinInstanceIndex) => ({
      thinInstanceIndex,
      stableIndex: node.stableIndex,
    }));
  }

  async getEdgeIndexMap(docId: string): Promise<EdgeIndexMapDto[]> {
    const doc = await this.findStaticObjectsOrThrow(docId);
    await this.ensureStableNodeIndices(docId, doc as StaticObjects & { save: () => Promise<unknown> });

    const validEdges = (doc.edges ?? []).filter(e => {
      const fromNode = (doc.nodes ?? []).find(n => n.stableIndex === e.from);
      const toNode = (doc.nodes ?? []).find(n => n.stableIndex === e.to);
      return fromNode && toNode;
    });

    return validEdges.map((edge, thinInstanceIndex) => ({
      thinInstanceIndex,
      stableIndex: edge.stableIndex,
    }));
  }

  async addNode(docId: string, node: Pick<Node, 'name' | 'x' | 'y'>): Promise<StaticObjectsDto> {
    const doc = await this.staticObjectsModel.findByIdAndUpdate(
      docId,
      {
        $push: {
          nodes: {
            ...node,
            stableIndex: new Types.ObjectId().toString(),
          },
        },
      },
      {
        returnDocument: 'after',
        runValidators: true,
      },
    );

    if (!doc) {
      throw new NotFoundException('StaticObjects not found');
    }

    await this.ensureStableNodeIndices(docId, doc as StaticObjects & { save: () => Promise<unknown> });
    await this.rebuildStaticObjectsAssets(docId, doc);

    return toStaticObjectsDto(doc);
  }

  async deleteNode(docId: string, stableIndex: string): Promise<StaticObjectsDto> {
    const doc = await this.findStaticObjectsOrThrow(docId);
    await this.ensureStableNodeIndices(docId, doc as StaticObjects & { save: () => Promise<unknown> });

    const nextNodes = (doc.nodes ?? []).filter((node) => node.stableIndex !== stableIndex);

    if (nextNodes.length === doc.nodes.length) {
      throw new NotFoundException('Node not found');
    }

    const nextEdges = (doc.edges ?? []).filter((edge) => edge.from !== stableIndex && edge.to !== stableIndex);

    doc.nodes = nextNodes;
    doc.edges = nextEdges;
    await (doc as StaticObjects & { save: () => Promise<unknown> }).save();
    await this.rebuildStaticObjectsAssets(docId, doc);

    return toStaticObjectsDto(doc);
  }

  async addEdge(docId: string, edge: Pick<Edge, 'from' | 'to'>): Promise<StaticObjectsDto> {
    const doc = await this.findStaticObjectsOrThrow(docId);
    
    const edgeExists = (doc.edges ?? []).some(
      (e) => (e.from === edge.from && e.to === edge.to) || (e.from === edge.to && e.to === edge.from)
    );

    if (edgeExists) {
      return toStaticObjectsDto(doc);
    }

    const updatedDoc = await this.staticObjectsModel.findByIdAndUpdate(
      docId,
      {
        $push: {
          edges: {
            ...edge,
            stableIndex: new Types.ObjectId().toString(),
          },
        },
      },
      {
        returnDocument: 'after',
        runValidators: true,
      }
    );

    if (!updatedDoc) {
      throw new NotFoundException('StaticObjects not found');
    }

    await this.ensureStableNodeIndices(docId, updatedDoc as StaticObjects & { save: () => Promise<unknown> });
    await this.rebuildStaticObjectsAssets(docId, updatedDoc);

    return toStaticObjectsDto(updatedDoc);
  }

  async deleteEdge(docId: string, stableIndex: string): Promise<StaticObjectsDto> {
    const doc = await this.findStaticObjectsOrThrow(docId);
    await this.ensureStableNodeIndices(docId, doc as StaticObjects & { save: () => Promise<unknown> });

    const nextEdges = (doc.edges ?? []).filter((edge) => edge.stableIndex !== stableIndex);

    if (nextEdges.length === doc.edges.length) {
      throw new NotFoundException('Edge not found');
    }

    doc.edges = nextEdges;
    await (doc as StaticObjects & { save: () => Promise<unknown> }).save();
    await this.rebuildStaticObjectsAssets(docId, doc);

    return toStaticObjectsDto(doc);
  }
}
