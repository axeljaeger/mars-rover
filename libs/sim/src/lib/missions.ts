import {
  addOreField,
  createCostmap,
  createOreCells,
  type OreCells,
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
  readonly harvesterOrder: {
    readonly cost: number;
    readonly deliveryS: number;
    readonly max: number;
    /** Charge a delivered harvester arrives with (share of its battery); default full. */
    readonly batteryShare?: number;
  };
  readonly power?: z.input<typeof PowerSpecSchema>;
  readonly harvester?: z.input<typeof HarvesterSpecSchema>;
  /**
   * Simulated seconds per real second while playing. The physics stay real
   * (metres, kWh, minutes of charging); the game just runs this much faster,
   * so a mission takes a few minutes without a time-warp control.
   */
  readonly timeScale: number;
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
    'The ship is down and the refinery is running. Two ore fields are in reach: the east field lies behind the ' +
    'curved ridge, which is too steep to cross – the route planner has to find the way round. The north field is ' +
    'open ground. Tap the harvester, then tap a field to send it there. ' +
    'The ship alone charges the harvester slowly. Spend the credits the refinery pays on solar fields for more energy, ' +
    'a battery storage for fast charging, and a landing pad for a second harvester – it arrives with an almost empty ' +
    'battery.',
  map: {
    seed: 11,
    // Coarse on purpose: 32 × 32 cells of 10 m. Short drives, little time warp, every cell readable.
    sizeM: 320,
    cellSize: 10,
    padRadiusM: 50,
    boulderDensity: 0.004,
    ridgeBoulderDensity: 0.08,
    base: { x: -95, z: -25 },
    ridges: [
      {
        // An arc around the eastern field, open on its far side.
        points: arc({ x: 55, z: -25 }, 45, 95, 265),
        heightM: 16,
        widthM: 7,
        taperM: 20,
      },
    ],
    ore: [
      { id: 'east', x: 55, z: -25, tonnes: 6, radiusM: 25 },
      { id: 'north', x: -30, z: 95, tonnes: 6, radiusM: 25 },
    ],
  },
  facing: { x: 55, z: -25 },
  goalKg: 10_000,
  // Needs the battery storage: two solar fields alone take 2:32, with the storage 2:10.
  parTimeS: 2.2 * 3600,
  parKWhPerTonne: 0.38,
  startBuildings: ['lander', 'refinery'],
  creditsPerKg: 1,
  startCredits: 0,
  buildOptions: [
    { kind: 'solar', cost: 900, buildS: 600, plots: ['solar-1', 'solar-2'] },
    { kind: 'battery', cost: 1500, buildS: 900, plots: ['battery'] },
    { kind: 'landingPad', cost: 1000, buildS: 600, plots: ['landing-pad'] },
  ],
  // Flown in nearly flat: a second harvester needs energy too, it is no free battery.
  harvesterOrder: { cost: 2000, deliveryS: 900, max: 2, batteryShare: 0.2 },
  // Energy vs power: solar fields add energy, but the charger only gets what is generated right now plus
  // what the ship's small battery can push (0.5 kW). A battery storage keeps the surplus while the
  // harvesters are out and pushes 5 kW: the harvester charges in minutes instead of most of an hour.
  power: { solarKW: 0.8, shipStoreKW: 0.5 },
  // Par 2:12 h simulated = 2:56 at the table.
  timeScale: 45,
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

/** The mission's ore as cells, fresh for one play. Deterministic, so the page can draw it before the worker starts. */
export function layOre(site: MissionSite): OreCells {
  const cells = createOreCells(site.costmap.field.grid);
  for (const field of site.ore) addOreField(cells, field, { seed: site.mission.map.seed, obstacles: site.costmap.obstacles });
  return cells;
}
