import { describe, expect, it } from 'vitest';
import { buildMapPreviewSvg } from './map-preview-svg';

describe('buildMapPreviewSvg', () => {
  it('renders a placeholder for empty maps', () => {
    expect(buildMapPreviewSvg([], [])).toContain('NO NODES');
  });

  it('draws one marker per node and one line per resolvable edge', () => {
    const svg = buildMapPreviewSvg(
      [
        { stableIndex: 'a', name: 'A', x: 0, y: 0 },
        { stableIndex: 'b', name: 'B', x: 3, y: 2 },
      ],
      [
        { stableIndex: 'ab', from: 'a', to: 'b' },
        { stableIndex: 'dangling', from: 'a', to: 'ghost' },
      ],
    );
    expect(svg.match(/<line /g)).toHaveLength(1);
    expect(svg.match(/r="7"/g)).toHaveLength(2);
    expect(svg).not.toContain('NaN');
  });
});
