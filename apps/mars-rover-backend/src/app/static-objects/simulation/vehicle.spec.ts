import { describe, expect, it } from 'vitest';
import { Vehicle } from './vehicle';

const nodes = [
  { stableIndex: 'a', name: 'A', x: 0, y: 0 },
  { stableIndex: 'b', name: 'B', x: 2, y: 0 },
];
const edges = [{ stableIndex: 'ab', from: 'a', to: 'b' }];

describe('Vehicle', () => {
  it('starts on the first node', () => {
    expect(new Vehicle('map', nodes, edges).snapshot()).toMatchObject({ x: 0, y: 0, currentNodeId: 'a', targetNodeId: null });
  });

  it('drives along the path at constant speed and arrives', () => {
    const vehicle = new Vehicle('map', nodes, edges);
    vehicle.driveTo('b');
    vehicle.step(0.5); // 2 units/s → 1 unit
    expect(vehicle.snapshot()).toMatchObject({ x: 1, y: 0, targetNodeId: 'b', path: ['b'] });
    vehicle.step(1);
    expect(vehicle.snapshot()).toMatchObject({ x: 2, y: 0, currentNodeId: 'b', targetNodeId: null, path: [] });
  });

  it('rejects unreachable targets', () => {
    expect(() => new Vehicle('map', nodes, []).driveTo('b')).toThrow('No path found');
  });
});
