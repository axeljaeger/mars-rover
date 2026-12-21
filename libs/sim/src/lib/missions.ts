import {
  addOreField,
  createCostmap,
  createOreCells,
  type OreCells,
  generateCrater,
  generatePlain,
  type Costmap,
  type CraterMap,
  type CraterParamsSchema,
  type OreDeposit,
  type PlainMap,
  type PlainParamsSchema,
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

/** The mission's terrain: which generator builds it, and its parameters. */
export type MissionMap =
  | ({ readonly kind: 'plain' } & z.input<typeof PlainParamsSchema>)
  | ({ readonly kind: 'crater' } & z.input<typeof CraterParamsSchema>);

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
  readonly map: MissionMap;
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
    kind: 'plain',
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

/**
 * Mission 2, "Switchbacks": the ship stands on the plain beside a crater. A
 * small field lies up here, the bulk of the ore on the crater floor. The wall
 * is cliff except for one slumped stretch, and even that is steeper than the
 * harvester may drive head-on: the planner zigzags. Nobody drew that road –
 * it follows from the pitch limit and the price of a turn.
 */
export const SWITCHBACKS: MissionSpec = {
  id: 'switchbacks',
  title: 'Switchbacks',
  lesson: 'Slopes in the cost model',
  briefing:
    'Most of the ore lies on the crater floor, 75 metres down. The wall is a cliff except for one slumped stretch, and ' +
    'even there it is too steep to drive straight down – watch the route planner find the switchbacks. ' +
    'Driving down is almost free, but climbing out with a full bin drains the battery, so the harvester turns ' +
    'back early enough to get home. The small plateau field is the cheap ore: it pays for a battery storage, a landing ' +
    'pad and a second harvester, but it does not hold enough for the goal.',
  map: {
    kind: 'crater',
    seed: 18,
    // Finer than mission 1: the hairpins need a few cells of width.
    sizeM: 720,
    cellSize: 8,
    diameterM: 420,
    depthM: 75,
    rimHeightM: 12,
    wallSlopeDeg: 46,
    rampSlopeDeg: 34.5,
    gullyDepthM: 2,
    roughnessM: 1,
    baseDistanceM: 300,
    padRadiusM: 50,
    ore: [
      { id: 'plateau', x: -95, z: 285, tonnes: 4, radiusM: 25 },
      { id: 'crater', x: -20, z: -45, tonnes: 12, radiusM: 36 },
    ],
  },
  facing: { x: 0, z: 0 },
  goalKg: 8000,
  // 3:08 at the table. Plateau first takes 2:48 with the second harvester before the storage, 2:58 the other
  // way round, 3:13 with the storage alone and 3:42 without building. Starting in the crater: 3:49 at best.
  parTimeS: 2.35 * 3600,
  // Every tonne from the crater costs its climb: 0.58 with the plateau field worked out first, 0.81 without it.
  parKWhPerTonne: 0.65,
  // A trip into the crater takes nearly half a battery, so the base starts with both solar fields.
  startBuildings: ['lander', 'refinery', 'solar-1', 'solar-2'],
  creditsPerKg: 1,
  startCredits: 0,
  buildOptions: FIRST_SHIFT.buildOptions.filter((option) => option.kind !== 'solar'),
  harvesterOrder: FIRST_SHIFT.harvesterOrder,
  power: FIRST_SHIFT.power,
  timeScale: 45,
  harvester: FIRST_SHIFT.harvester,
};

/** In playing order. */
export const MISSIONS: readonly MissionSpec[] = [FIRST_SHIFT, SWITCHBACKS];

export const findMission = (id: string) => MISSIONS.find((mission) => mission.id === id) ?? null;

/** Everything a mission runs on. */
export interface MissionSite {
  readonly mission: MissionSpec;
  readonly terrain: PlainMap | CraterMap;
  readonly layout: BaseLayout;
  /** Boulders and buildings as obstacles. */
  readonly costmap: Costmap;
  readonly ore: readonly OreDeposit[];
}

/** Map, base around the landed ship, costmap. Deterministic: same mission, same site. */
export function createMissionSite(mission: MissionSpec): MissionSite {
  const terrain = mission.map.kind === 'crater' ? generateCrater(mission.map) : generatePlain(mission.map);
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
  for (const field of site.ore) addOreField(cells, field, { seed: site.terrain.params.seed, obstacles: site.costmap.obstacles });
  return cells;
}
