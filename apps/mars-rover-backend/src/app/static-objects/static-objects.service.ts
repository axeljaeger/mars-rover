import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { mongo, Types, type Connection, type Model } from 'mongoose';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import type {
  CreateEdgeDto,
  CreateNodeDto,
  CreateStaticObjectsDto,
  IndexMapEntryDto,
  StaticObjectsDto,
} from '@mars-rover/mars-rover-shared';
import { StaticObjects, type StaticObjectsDocument } from './schemas/static-objects.schema';
import { toStaticObjectsDto } from './static-objects.mapper';
import { buildMapGlb } from './map/map-glb';
import { buildMapPreviewSvg } from './map/map-preview-svg';
import { resolveEdges } from './map/map-graph';

/** Derived assets of a map, stored in GridFS under the map's ObjectId. */
const ASSETS = {
  map: { bucket: 'driveways', filename: 'model.glb', build: (doc: StaticObjects) => buildMapGlb(doc.nodes, doc.edges) },
  preview: { bucket: 'staticObjectsPreviews', filename: 'preview.svg', build: (doc: StaticObjects) => buildMapPreviewSvg(doc.nodes, doc.edges) },
} as const;

type AssetKind = keyof typeof ASSETS;

const newStableIndex = () => new Types.ObjectId().toString();

/**
 * CRUD for maps ("static objects"). Every mutation rebuilds the derived GLB and
 * SVG assets, so reads can stream them straight from GridFS.
 *
 * `:id` params are validated as ObjectIds by the controller's zod schema.
 */
@Injectable()
export class StaticObjectsService {
  private readonly buckets: Record<AssetKind, mongo.GridFSBucket>;

  constructor(
    @InjectConnection() connection: Connection,
    @InjectModel(StaticObjects.name) private readonly model: Model<StaticObjects>,
  ) {
    const db = connection.db;
    if (!db) {
      throw new Error('MongoDB connection is not initialized');
    }
    this.buckets = {
      map: new mongo.GridFSBucket(db, { bucketName: ASSETS.map.bucket }),
      preview: new mongo.GridFSBucket(db, { bucketName: ASSETS.preview.bucket }),
    };
  }

  async findAll(): Promise<StaticObjectsDto[]> {
    const docs = await this.model.find().exec();
    return docs.map(toStaticObjectsDto);
  }

  async find(id: string): Promise<StaticObjectsDto> {
    return toStaticObjectsDto(await this.findOrThrow(id));
  }

  async create(dto: CreateStaticObjectsDto): Promise<StaticObjectsDto> {
    const doc = await new this.model(dto).save();
    await this.rebuildAssets(doc);
    return toStaticObjectsDto(doc);
  }

  async rename(id: string, name: string): Promise<StaticObjectsDto> {
    const doc = await this.model.findByIdAndUpdate(id, { name }, { returnDocument: 'after' }).exec();
    if (!doc) throw this.notFound();
    return toStaticObjectsDto(doc);
  }

  async delete(id: string): Promise<StaticObjectsDto> {
    const doc = await this.model.findByIdAndDelete(id).exec();
    if (!doc) throw this.notFound();
    await Promise.all(Object.values(this.buckets).map((bucket) => bucket.delete(doc._id).catch(() => undefined)));
    return toStaticObjectsDto(doc);
  }

  addNode(id: string, node: CreateNodeDto): Promise<StaticObjectsDto> {
    return this.mutate(id, (doc) => {
      doc.nodes.push({ ...node, stableIndex: newStableIndex() });
    });
  }

  deleteNode(id: string, stableIndex: string): Promise<StaticObjectsDto> {
    return this.mutate(id, (doc) => {
      const nodes = doc.nodes.filter((node) => node.stableIndex !== stableIndex);
      if (nodes.length === doc.nodes.length) throw new NotFoundException('Node not found');
      doc.nodes = nodes;
      doc.edges = doc.edges.filter((edge) => edge.from !== stableIndex && edge.to !== stableIndex);
    });
  }

  addEdge(id: string, { from, to }: CreateEdgeDto): Promise<StaticObjectsDto> {
    return this.mutate(id, (doc) => {
      const exists = doc.edges.some(
        (e) => (e.from === from && e.to === to) || (e.from === to && e.to === from),
      );
      if (!exists) doc.edges.push({ from, to, stableIndex: newStableIndex() });
    });
  }

  deleteEdge(id: string, stableIndex: string): Promise<StaticObjectsDto> {
    return this.mutate(id, (doc) => {
      const edges = doc.edges.filter((edge) => edge.stableIndex !== stableIndex);
      if (edges.length === doc.edges.length) throw new NotFoundException('Edge not found');
      doc.edges = edges;
    });
  }

  /** Thin-instance index → stable id, in the same order as the nodes in the GLB. */
  async getNodeIndexMap(id: string): Promise<IndexMapEntryDto[]> {
    const doc = await this.findOrThrow(id);
    return doc.nodes.map((node, thinInstanceIndex) => ({ thinInstanceIndex, stableIndex: node.stableIndex }));
  }

  /** Thin-instance index → stable id, in the same order as the edges in the GLB. */
  async getEdgeIndexMap(id: string): Promise<IndexMapEntryDto[]> {
    const doc = await this.findOrThrow(id);
    return resolveEdges(doc.nodes, doc.edges).map(({ edge }, thinInstanceIndex) => ({
      thinInstanceIndex,
      stableIndex: edge.stableIndex,
    }));
  }

  /** Opens a download stream for a derived asset, rebuilding it first if it is missing. */
  async openAsset(id: string, kind: AssetKind) {
    const doc = await this.findOrThrow(id);
    const bucket = this.buckets[kind];
    if (!(await bucket.find({ _id: doc._id }).hasNext())) {
      await this.storeAsset(doc, kind);
    }
    return { filename: ASSETS[kind].filename, stream: bucket.openDownloadStream(doc._id) };
  }

  private async mutate(id: string, change: (doc: StaticObjectsDocument) => void): Promise<StaticObjectsDto> {
    const doc = await this.findOrThrow(id);
    change(doc);
    await doc.save();
    await this.rebuildAssets(doc);
    return toStaticObjectsDto(doc);
  }

  private async findOrThrow(id: string): Promise<StaticObjectsDocument> {
    const doc = await this.model.findById(id).exec();
    if (!doc) throw this.notFound();
    return doc;
  }

  private notFound() {
    return new NotFoundException('Map not found');
  }

  private async rebuildAssets(doc: StaticObjectsDocument) {
    await Promise.all((Object.keys(ASSETS) as AssetKind[]).map((kind) => this.storeAsset(doc, kind)));
  }

  private async storeAsset(doc: StaticObjectsDocument, kind: AssetKind) {
    const { filename, build } = ASSETS[kind];
    const bucket = this.buckets[kind];
    const content = await build(doc);
    await bucket.delete(doc._id).catch(() => undefined);
    await pipeline(Readable.from([Buffer.from(content)]), bucket.openUploadStreamWithId(doc._id, filename));
  }
}
