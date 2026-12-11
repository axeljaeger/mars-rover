import { z } from 'zod';

/**
 * Single source of truth for the static-objects API contract.
 *
 * - The NestJS backend validates request bodies and params with these schemas
 *   (via the built-in `StandardSchemaValidationPipe`) and documents them in
 *   OpenAPI through zod's Standard JSON Schema support.
 * - The Angular frontend attaches the very same schemas to signal forms via
 *   `validateStandardSchema()`, so client and server agree on every rule.
 *
 * `.meta({ id })` turns a schema into a named OpenAPI component, which keeps
 * the generated client types (`libs/mars-rover-api`) readable.
 */

export const MAP_NAME_MAX_LENGTH = 80;

export const ObjectIdSchema = z
  .string()
  .regex(/^[0-9a-f]{24}$/i, 'Must be a 24 character hex ObjectId');

export const MapNameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(MAP_NAME_MAX_LENGTH, `Name must be at most ${MAP_NAME_MAX_LENGTH} characters`);

const CoordinateSchema = z.number().finite();

// ---------------------------------------------------------------------------
// Read models
// ---------------------------------------------------------------------------

export const NodeSchema = z
  .object({
    stableIndex: z.string(),
    name: z.string(),
    x: CoordinateSchema,
    y: CoordinateSchema,
  })
  .meta({ id: 'NodeDto' });

export const EdgeSchema = z
  .object({
    stableIndex: z.string(),
    from: z.string().describe('stableIndex of the source node'),
    to: z.string().describe('stableIndex of the target node'),
  })
  .meta({ id: 'EdgeDto' });

export const StaticObjectsSchema = z
  .object({
    id: ObjectIdSchema,
    name: z.string(),
    nodes: z.array(NodeSchema),
    edges: z.array(EdgeSchema),
    isRunning: z.boolean(),
  })
  .meta({ id: 'StaticObjectsDto' });

export const IndexMapEntrySchema = z
  .object({
    thinInstanceIndex: z.int().nonnegative(),
    stableIndex: z.string(),
  })
  .meta({ id: 'IndexMapEntryDto' });

// ---------------------------------------------------------------------------
// Commands (request bodies)
// ---------------------------------------------------------------------------

export const CreateStaticObjectsSchema = z
  .object({ name: MapNameSchema })
  .meta({ id: 'CreateStaticObjectsDto' });

export const RenameStaticObjectsSchema = z
  .object({ name: MapNameSchema })
  .meta({ id: 'RenameStaticObjectsDto' });

export const CreateNodeSchema = z
  .object({
    name: z.string().trim().min(1).max(MAP_NAME_MAX_LENGTH),
    x: CoordinateSchema,
    y: CoordinateSchema,
  })
  .meta({ id: 'CreateNodeDto' });

export const CreateEdgeSchema = z
  .object({
    from: z.string().min(1),
    to: z.string().min(1),
  })
  .refine(({ from, to }) => from !== to, {
    message: 'An edge must connect two different nodes',
    path: ['to'],
  })
  .meta({ id: 'CreateEdgeDto' });

export const DriveToNodeSchema = z
  .object({ targetNodeId: z.string().min(1) })
  .meta({ id: 'DriveToNodeDto' });

// ---------------------------------------------------------------------------
// Inferred types: use these instead of hand-written interfaces.
// ---------------------------------------------------------------------------

export type NodeDto = z.infer<typeof NodeSchema>;
export type EdgeDto = z.infer<typeof EdgeSchema>;
export type StaticObjectsDto = z.infer<typeof StaticObjectsSchema>;
export type IndexMapEntryDto = z.infer<typeof IndexMapEntrySchema>;
export type CreateStaticObjectsDto = z.infer<typeof CreateStaticObjectsSchema>;
export type RenameStaticObjectsDto = z.infer<typeof RenameStaticObjectsSchema>;
export type CreateNodeDto = z.infer<typeof CreateNodeSchema>;
export type CreateEdgeDto = z.infer<typeof CreateEdgeSchema>;
export type DriveToNodeDto = z.infer<typeof DriveToNodeSchema>;

// ---------------------------------------------------------------------------
// Simulation stream (Server-Sent Events payload)
// ---------------------------------------------------------------------------

export const VehiclePositionEventSchema = z.object({
  type: z.literal('vehicle-position'),
  staticObjectsId: z.string(),
  x: CoordinateSchema,
  y: CoordinateSchema,
  /** Heading in radians, measured from the +x axis. */
  angle: z.number(),
  currentNodeId: z.string().nullable(),
  targetNodeId: z.string().nullable(),
  /** Remaining stableIndices to drive through. */
  path: z.array(z.string()),
});

export type VehiclePositionEvent = z.infer<typeof VehiclePositionEventSchema>;
