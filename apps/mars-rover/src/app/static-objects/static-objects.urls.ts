/**
 * URLs that are consumed directly by the browser (Babylon loader, <img>, EventSource)
 * and therefore cannot go through the generated fetch client.
 */
const base = (id: string) => `/api/static-objects/${encodeURIComponent(id)}`;

export const staticObjectsMapUrl = (id: string) => `${base(id)}/map`;
export const staticObjectsPreviewUrl = (id: string) => `${base(id)}/preview.svg`;
export const simulationStreamUrl = (id: string) => `${base(id)}/simulation/stream`;
