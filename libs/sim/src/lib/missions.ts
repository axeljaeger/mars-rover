import {
  createCostmap,
  generatePlain,
  type Costmap,
  type OreDeposit,
  type PlainParams,
  type PlainParamsSchema,
  type TerrainMap,
} from '@mars-rover/terrain';
import type { z } from 'zod';
import { addBuildingObstacles, layoutBase, type BaseLayout, type BuildingKind } from './base-layout';
import type { HarvesterSpecSchema } from './harvester-sim';
import type { PowerSpecSchema } from './power';

/** Something the player can build with credits, on one of the base's reserved plots. */
export interface BuildOption {
  readonly kind: Extract<BuildingKind, 'solar' | 'battery' | 'landingPad'>;
  readonly cost: number;
  /** Simulated seconds from order to working building. */
  readonly buildS: number;
  /** Building ids of the base layout that can take one; built in this order. */
  readonly plots: readonly string[];
}

/**
 * A mission: a hand-built map, a goal and the yardsticks for the stars.
 * Data only – {@link createMissionSite} turns it into a playable site, the
 * same way in the page, the worker and (later) the server.
 */
export interface MissionSpec {
  readonly id: string;
  readonly title: string;
  /** The one thing this mission teaches. */
  readonly lesson: string;
  readonly briefing: string;
  readonly map: z.input<typeof PlainParamsSchema>;
  /** Where the base faces: the refinery ramp and the charging bay point here. */
  readonly facing: { readonly x: number; readonly z: number };
  /** Deliver this much ore to the refinery to finish. */
  readonly goalKg: number;
  /** Second star: finished within this much simulated time. */
  readonly parTimeS: number;
  /** Third star: driving energy per delivered tonne at most this. */
  readonly parKWhPerTonne: number;
  /** Building ids of the base layout that stand at the start; the other plots are empty. */
  readonly startBuildings: readonly string[];
  /** The refinery pays this per kg of ore. */
  readonly creditsPerKg: number;
  readonly startCredits: number;
  readonly buildOptions: readonly BuildOption[];
  /** More harvesters, flown in by the lander once the landing pad stands. */
  readonly harvesterOrder: { readonly cost: number; readonly deliveryS: number; readonly max: number };
  readonly power?: z.input<typeof PowerSpecSchema>;
  readonly harvester?: z.input<typeof HarvesterSpecSchema>;
}

/**
 * Mission 1, "First shift": a nearly flat plain, the ship has landed, the
 * refinery stands. One ore field lies close as the crow flies but behind a
 * rocky ridge; the other is farther out in the open. Which one is really
 * nearer? A* answers that – the overlay shows how it searched.
 */
export const FIRST_SHIFT: MissionSpec = {
  id: 'first-shift',
  title: 'First shift',
  lesson: 'A* on the grid',
  briefing:
    'The ship is down and the refinery is running. Send the harvester to an ore field and bring in the first iron. ' +
    'The ridge east of the base is too steep to cross – the route planner has to find the way round. ' +
    'The ship alone charges the harvester slowly: spend the credits the refinery pays on solar fields, a battery storage ' +
    'and a landing pad – then order a second harvester.',
  map: {
    seed: 11,
    base: { x: -200, z: -40 },
    ridges: [
      {
        // An arc around the eastern field, open on its far side.
        points: arc({ x: 30, z: -40 }, 70, 95, 265),
        heightM: 12,
        widthM: 6,
        taperM: 30,
      },
    ],
    ore: [
      { id: 'east', x: 30, z: -40, tonnes: 5, radiusM: 30 },
      { id: 'north', x: -70, z: 190, tonnes: 5, radiusM: 32 },
    ],
  },
  facing: { x: 30, z: -40 },
  goalKg: 8000,
  parTimeS: 3.25 * 3600,
  parKWhPerTonne: 0.45,
  startBuildings: ['lander', 'refinery'],
  creditsPerKg: 1,
  startCredits: 0,
  buildOptions: [
    { kind: 'solar', cost: 900, buildS: 600, plots: ['solar-1', 'solar-2'] },
    { kind: 'battery', cost: 1500, buildS: 900, plots: ['battery'] },
    { kind: 'landingPad', cost: 1000, buildS: 600, plots: ['landing-pad'] },
  ],
  harvesterOrder: { cost: 2000, deliveryS: 900, max: 2 },
  // The harvester takes up to 6 kW; what it gets depends on what the base can supply.
  harvester: { chargeKW: 6 },
};

export const MISSIONS: readonly MissionSpec[] = [FIRST_SHIFT];

export const findMission = (id: string) => MISSIONS.find((mission) => mission.id === id) ?? null;

/** Everything a mission runs on. */
export interface MissionSite {
  readonly mission: MissionSpec;
  readonly terrain: TerrainMap & { readonly params: PlainParams };
  readonly layout: BaseLayout;
  /** Boulders and buildings as obstacles. */
  readonly costmap: Costmap;
  readonly ore: readonly OreDeposit[];
}

/** Map, base around the landed ship, costmap. Deterministic: same mission, same site. */
export function createMissionSite(mission: MissionSpec): MissionSite {
  const terrain = generatePlain(mission.map);
  const layout = layoutBase(terrain.base, mission.facing);
  const obstacles = addBuildingObstacles(terrain.field.grid, terrain.obstacles, layout.buildings);
  const costmap = createCostmap(terrain.field, {}, obstacles);
  return { mission, terrain, layout, costmap, ore: terrain.ore };
}

/** Points on a circular arc, angles in degrees from +x towards +z. */
function arc(center: { x: number; z: number }, radius: number, fromDeg: number, toDeg: number, steps = 12) {
  return Array.from({ length: steps + 1 }, (_, k) => {
    const a = ((fromDeg + ((toDeg - fromDeg) * k) / steps) * Math.PI) / 180;
    return { x: Math.round(center.x + Math.cos(a) * radius), z: Math.round(center.z + Math.sin(a) * radius) };
  });
}
