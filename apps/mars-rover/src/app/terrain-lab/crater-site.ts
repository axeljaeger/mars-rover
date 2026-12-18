import { addBuildingObstacles, layoutBase } from '@mars-rover/sim';
import { createCostmap, generateCrater } from '@mars-rover/terrain';

/** What defines a crater site; the page and the simulation worker build the same site from it. */
export interface CraterSiteParams {
  readonly seed: number;
  readonly maxPitchDeg: number;
  readonly maxRollDeg: number;
}

/** The levelled pad has to hold the whole starting base. */
const PAD_RADIUS_M = 55;

/** Crater, base layout around the landed ship, and a costmap with boulders and buildings as obstacles. */
export function createCraterSite({ seed, maxPitchDeg, maxRollDeg }: CraterSiteParams) {
  const crater = generateCrater({ seed, padRadiusM: PAD_RADIUS_M });
  const layout = layoutBase(crater.base, crater.center);
  const obstacles = addBuildingObstacles(crater.field.grid, crater.obstacles, layout.buildings);
  const costmap = createCostmap(crater.field, { vehicle: { maxPitchDeg, maxRollDeg } }, obstacles);
  return { crater, layout, costmap };
}

export type CraterSite = ReturnType<typeof createCraterSite>;
