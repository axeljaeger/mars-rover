import { describe, expect, it } from 'vitest';
import { GridSpecSchema, nearestNode } from './grid';
import { addOreField, createOreCells, oreNodeAt, oreRemaining, takeOre } from './ore';

const grid = GridSpecSchema.parse({ cols: 33, rows: 33, cellSize: 10, originX: -160, originZ: -160 });
const deposit = { id: 'a', x: 0, z: 0, tonnes: 5, radiusM: 30 };

describe('ore cells', () => {
  it('lays a patch inside the disc holding the field’s tonnes, richest in the middle', () => {
    const cells = createOreCells(grid);
    addOreField(cells, deposit, { seed: 3 });
    const total = cells.kg.reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(5000, 0);
    expect(oreRemaining(cells, 'a')).toBeCloseTo(5000, 0);
    expect(cells.kg[nearestNode(grid, { x: 0, z: 0 })]).toBeGreaterThan(0);
    expect(cells.kg[nearestNode(grid, { x: 60, z: 0 })]).toBe(0);
    const occupied = cells.field.filter((f) => f === 0).length;
    expect(occupied).toBeGreaterThan(5);
  });

  it('keeps obstacles clear', () => {
    const obstacles = new Uint8Array(33 * 33);
    obstacles[nearestNode(grid, { x: 0, z: 0 })] = 1;
    const cells = createOreCells(grid);
    addOreField(cells, deposit, { obstacles });
    expect(cells.kg[nearestNode(grid, { x: 0, z: 0 })]).toBe(0);
  });

  it('scrapes a strip of the cell under the blade, up to the room in the bin', () => {
    const cells = createOreCells(grid);
    addOreField(cells, deposit);
    const at = { x: 0, z: 0 };
    const before = cells.kg[oreNodeAt(cells, at)];
    const kg = takeOre(cells, 'a', at, 10, { swathM: 4, efficiency: 1, maxKg: 1e6 });
    expect(kg).toBeCloseTo(before * 0.4);
    expect(oreRemaining(cells, 'a')).toBeCloseTo(5000 - kg, 3);
    expect(takeOre(cells, 'a', at, 10, { swathM: 4, efficiency: 1, maxKg: 3 })).toBe(3);
    expect(takeOre(cells, 'b', at, 10, { swathM: 4, efficiency: 1, maxKg: 1e6 })).toBe(0);
  });
});
