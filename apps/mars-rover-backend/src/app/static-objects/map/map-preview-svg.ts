import { resolveEdges, type MapEdge, type MapNode } from './map-graph';

const WIDTH = 240;
const HEIGHT = 160;
const PADDING = 24;

const frame = (content: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="Map preview">
  <defs>
    <linearGradient id="terrain" x1="0" x2="1" y1="0" y2="1">
      <stop offset="0" stop-color="#3a251f"/>
      <stop offset="0.52" stop-color="#6d3c2e"/>
      <stop offset="1" stop-color="#1c2d34"/>
    </linearGradient>
    <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse">
      <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#d7fffa" stroke-opacity=".1" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="#11171a"/>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#terrain)" opacity=".72"/>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#grid)"/>
${content}
</svg>`;

const EMPTY = `  <circle cx="${WIDTH / 2}" cy="${HEIGHT / 2}" r="8" fill="#48d7c2" opacity=".55"/>
  <text x="${WIDTH / 2}" y="${HEIGHT / 2 + 24}" text-anchor="middle" fill="#d7fffa" font-family="monospace" font-size="10">NO NODES</text>`;

const f = (n: number) => n.toFixed(1);

/** Renders a small top-down SVG thumbnail of the map, fitted into the frame. */
export function buildMapPreviewSvg(nodes: readonly MapNode[], edges: readonly MapEdge[]): string {
  if (nodes.length === 0) {
    return frame(EMPTY);
  }

  const xs = nodes.map(({ x }) => x);
  const ys = nodes.map(({ y }) => y);
  const minX = Math.min(...xs, 0);
  const minY = Math.min(...ys, 0);
  const spanX = Math.max(Math.max(...xs, 0) - minX, 1);
  const spanY = Math.max(Math.max(...ys, 0) - minY, 1);
  const scale = Math.min((WIDTH - PADDING * 2) / spanX, (HEIGHT - PADDING * 2) / spanY);
  const offsetX = (WIDTH - spanX * scale) / 2;
  const offsetY = (HEIGHT - spanY * scale) / 2;

  const project = ({ x, y }: MapNode) => ({
    x: offsetX + (x - minX) * scale,
    y: HEIGHT - (offsetY + (y - minY) * scale),
  });

  const lines = resolveEdges(nodes, edges).map(({ from, to }) => {
    const [a, b] = [project(from), project(to)];
    return `  <line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(b.x)}" y2="${f(b.y)}" stroke="#48d7c2" stroke-width="3" stroke-linecap="round" opacity="0.82"/>`;
  });

  const markers = nodes.map((node, index) => {
    const p = project(node);
    return `  <g>
    <circle cx="${f(p.x)}" cy="${f(p.y)}" r="7" fill="#f4d35e" stroke="#11171a" stroke-width="3"/>
    <circle cx="${f(p.x)}" cy="${f(p.y)}" r="12" fill="none" stroke="#48d7c2" stroke-opacity=".28" stroke-width="2"/>
    <text x="${f(p.x)}" y="${f(p.y - 14)}" text-anchor="middle" fill="#d7fffa" font-family="monospace" font-size="9">${index + 1}</text>
  </g>`;
  });

  return frame([...lines, ...markers].join('\n'));
}
