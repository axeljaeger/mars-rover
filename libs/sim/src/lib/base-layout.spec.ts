import { GridSpecSchema, nearestNode, nodeCount } from '@mars-rover/terrain';
import { describe, expect, it } from 'vitest';
import { addBuildingObstacles, layoutBase, toWorld } from './base-layout';

describe('toWorld', () => {
  it('turns the asset frame by yaw, counter-clockwise from +x towards +z', () => {
    const p = toWorld({ at: { x: 10, z: 20 }, yaw: Math.PI / 2 }, 3, 0);
    expect(p.x).toBeCloseTo(10);
    expect(p.z).toBeCloseTo(23);
  });
});

describe('layoutBase', () => {
  const ship = { x: 900, z: 0 };
  const layout = layoutBase(ship, { x: 0, z: 0 });

  it('puts the charging bay on the crater side of the ship', () => {
    expect(layout.dock.at.x).toBeLessThan(ship.x);
    expect(layout.dock.approach.x).toBeLessThan(layout.dock.at.x);
  });

  it('runs the refinery lane towards the ship, coming from the crater', () => {
    const { entry, deck, exit } = layout.unload;
    expect(entry.x).toBeLessThan(deck.x);
    expect(deck.x).toBeLessThan(exit.x);
  });

  it('blocks building footprints but keeps every stopping point drivable', () => {
    const grid = GridSpecSchema.parse({ cols: 61, rows: 61, cellSize: 2, originX: 840, originZ: -60 });
    const obstacles = addBuildingObstacles(grid, new Uint8Array(nodeCount(grid)), layout.buildings);
    expect(obstacles[nearestNode(grid, ship)]).toBe(1);
    const { dock, unload } = layout;
    for (const point of [dock.approach, unload.entry, unload.exit, ...layout.parking]) expect(obstacles[nearestNode(grid, point)]).toBe(0);
  });
});
