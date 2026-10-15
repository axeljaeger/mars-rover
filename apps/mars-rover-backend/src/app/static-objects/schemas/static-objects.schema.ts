import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types, type HydratedDocument } from 'mongoose';

export type StaticObjectsDocument = HydratedDocument<StaticObjects>;

@Schema({ _id: false })
export class Node {
  @Prop({ required: true, default: () => new Types.ObjectId().toString() })
  stableIndex!: string;

  @Prop({ required: true })
  name!: string;

  @Prop({ required: true })
  x!: number;

  @Prop({ required: true })
  y!: number;
}

export const NodeSchema = SchemaFactory.createForClass(Node);

@Schema({ _id: false })
export class Edge {
  @Prop({ required: true, default: () => new Types.ObjectId().toString() })
  stableIndex!: string;

  @Prop({ required: true })
  from!: string; // stableIndex of the source node

  @Prop({ required: true })
  to!: string; // stableIndex of the target node
}

export const EdgeSchema = SchemaFactory.createForClass(Edge);

@Schema()
export class StaticObjects {
  @Prop()
  name!: string;

  @Prop({ type: [NodeSchema], default: [] })
  nodes!: Node[];

  @Prop({ type: [EdgeSchema], default: [] })
  edges!: Edge[];

  @Prop({ default: false })
  isRunning!: boolean;
}

export const StaticObjectsSchema = SchemaFactory.createForClass(StaticObjects);

StaticObjectsSchema.virtual('id').get(function () {
  return this._id.toString();
});
