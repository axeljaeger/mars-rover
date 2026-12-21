import {
  resource,
  type EnvironmentProviders,
  type Provider,
} from '@angular/core';
import { ActivatedRoute, provideRouter } from '@angular/router';
import type { StaticObjectsDto } from '@mars-rover/mars-rover-shared';

/**
 * Storybook support for routed pages: provides an `ActivatedRoute` whose
 * `resources` hold fixed data, the way the real route resources
 * (static-objects.resources.ts) would after loading. No backend needed.
 */
export function provideStoryRouteResources(
  values: Record<string, unknown>,
): (Provider | EnvironmentProviders)[] {
  return [
    provideRouter([]),
    {
      provide: ActivatedRoute,
      useFactory: () => ({
        resources: Object.fromEntries(
          Object.entries(values).map(([name, value]) => [
            name,
            resource({ loader: async () => value }),
          ]),
        ),
      }),
    },
  ];
}

export const storyMaps: StaticObjectsDto[] = [
  {
    id: '64a000000000000000000001',
    name: 'Kraterrand Nord',
    isRunning: false,
    nodes: [
      { stableIndex: 'n1', name: 'Lander', x: 0, y: 0 },
      { stableIndex: 'n2', name: 'Erzfeld A', x: 40, y: 25 },
      { stableIndex: 'n3', name: 'Raffinerie', x: -30, y: 35 },
    ],
    edges: [
      { stableIndex: 'e1', from: 'n1', to: 'n2' },
      { stableIndex: 'e2', from: 'n1', to: 'n3' },
    ],
  },
  {
    id: '64a000000000000000000002',
    name: 'Mäander Süd',
    isRunning: true,
    nodes: [{ stableIndex: 'n1', name: 'Lander', x: 0, y: 0 }],
    edges: [],
  },
];
