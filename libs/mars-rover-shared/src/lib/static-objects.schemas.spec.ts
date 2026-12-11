import { describe, expect, it } from 'vitest';
import { CreateEdgeSchema, MAP_NAME_MAX_LENGTH, ObjectIdSchema, RenameStaticObjectsSchema } from './static-objects.schemas';

describe('static-objects schemas', () => {
  it('trims map names and rejects blank or overlong ones', () => {
    expect(RenameStaticObjectsSchema.parse({ name: '  Gale Crater ' })).toEqual({ name: 'Gale Crater' });
    expect(RenameStaticObjectsSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(RenameStaticObjectsSchema.safeParse({ name: 'x'.repeat(MAP_NAME_MAX_LENGTH + 1) }).success).toBe(false);
  });

  it('rejects edges from a node to itself', () => {
    const result = CreateEdgeSchema.safeParse({ from: 'a', to: 'a' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(['to']);
  });

  it('validates ObjectIds', () => {
    expect(ObjectIdSchema.safeParse('6b1c0a825b0683b3fc621bea').success).toBe(true);
    expect(ObjectIdSchema.safeParse('nope').success).toBe(false);
  });

  it('implements Standard Schema + Standard JSON Schema (used by Nest, Swagger and Angular forms)', () => {
    const standard = RenameStaticObjectsSchema['~standard'];
    expect(standard.vendor).toBe('zod');
    expect(standard.validate).toBeTypeOf('function');
    expect(standard.jsonSchema.input).toBeTypeOf('function');
  });
});
