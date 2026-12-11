import { describe, expect, it } from 'vitest';
import { shortestPath } from './shortest-path';

const node = (stableIndex: string, x: number, y: number) => ({ stableIndex, name: stableIndex, x, y });
const edge = (from: string, to: string) => ({ stableIndex: `${from}-${to}`, from, to });

//   a ---- b
//   |      |
//   c ---- d ---- e      f (isolated)
const nodes = [node('a', 0, 0), node('b', 4, 0), node('c', 0, 1), node('d', 4, 1), node('e', 8, 1), node('f', 9, 9)];
const edges = [edge('a', 'b'), edge('a', 'c'), edge('c', 'd'), edge('b', 'd'), edge('d', 'e')];

describe('shortestPath', () => {
  it('returns just the start node when start equals target', () => {
    expect(shortestPath(nodes, edges, 'a', 'a')).toEqual(['a']);
  });

  it('prefers the shorter route by euclidean length', () => {
    // a-b-d = 4 + 1 = 5, a-c-d = 1 + 4 = 5 → equal; a→e must end with d, e
    expect(shortestPath(nodes, edges, 'a', 'e')?.slice(-2)).toEqual(['d', 'e']);
    expect(shortestPath(nodes, edges, 'c', 'b')).toEqual(['c', 'a', 'b']);
  });

  it('treats edges as undirected', () => {
    expect(shortestPath(nodes, edges, 'e', 'c')).toEqual(['e', 'd', 'c']);
  });

  it('returns null for unreachable or unknown nodes', () => {
    expect(shortestPath(nodes, edges, 'a', 'f')).toBeNull();
    expect(shortestPath(nodes, edges, 'a', 'missing')).toBeNull();
  });

  it('ignores dangling edges', () => {
    expect(shortestPath(nodes, [...edges, edge('a', 'ghost')], 'a', 'b')).toEqual(['a', 'b']);
  });
});
