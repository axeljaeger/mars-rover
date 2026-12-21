import { describe, expect, it } from 'vitest';
import { GridSpecSchema, nearestNode } from './grid';
import { addOreField, cellHasOre, createOreCells, harvestOrder, oreNodeAt, oreRemaining, takeFromCell } from './ore';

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

  it('empties a cell into the bin, up to the room in it', () => {
    const cells = createOreCells(grid);
    addOreField(cells, deposit);
    const node = oreNodeAt(cells, { x: 0, z: 0 });
    const before = cells.kg[node];
    expect(takeFromCell(cells, node, 10)).toBe(10);
    expect(oreRemaining(cells, 'a')).toBeCloseTo(4990, 3);
    expect(takeFromCell(cells, node, before - 12)).toBeCloseTo(before - 12, 3);
    // 2 kg of dust are left: written off, the cell is clean.
    expect(cells.kg[node]).toBe(0);
    expect(cellHasOre(cells, node)).toBe(false);
    expect(oreRemaining(cells, 'a')).toBeCloseTo(5000 - before, 2);
    expect(takeFromCell(cells, nearestNode(grid, { x: 150, z: 150 }), 100)).toBe(0);
  });

  it('works a field row by row from the corner nearest the base, like a CNC raster', () => {
    const cells = createOreCells(grid);
    addOreField(cells, deposit);
    const order = harvestOrder(cells, 'a', { x: -100, z: -100 });
    expect(order.length).toBe(cells.field.filter((f) => f === 0).length);
    const coords = order.map((k) => ({ i: k % grid.cols, j: Math.floor(k / grid.cols) }));
    // Rows from the base's side (low z) upwards …
    for (let k = 1; k < coords.length; k++) expect(coords[k].j).toBeGreaterThanOrEqual(coords[k - 1].j);
    // … the first from the base's side (low x), the next back the other way.
    const rowOf = (j: number) => coords.filter((c) => c.j === j).map((c) => c.i);
    const first = rowOf(coords[0].j);
    const second = rowOf(coords[first.length].j);
    expect(first).toEqual([...first].sort((a, b) => a - b));
    expect(second).toEqual([...second].sort((a, b) => b - a));
    const fromOtherSide = harvestOrder(cells, 'a', { x: 100, z: 100 });
    expect(Math.floor(fromOtherSide[0] / grid.cols)).toBe(Math.max(...coords.map((c) => c.j)));
  });
});
