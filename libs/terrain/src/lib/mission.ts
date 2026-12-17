import { findPath, type PathOptions, type PathResult } from './astar';
import type { Costmap } from './costmap';
import { planCoverage, type CoverageArea, type CoverageOptions, type CoveragePlan } from './coverage';
import { nearestNode, type WorldPoint } from './grid';

/** One harvesting trip: drive out, sweep the field, drive home. */
export interface MissionPlan {
  readonly outbound: PathResult;
  readonly coverage: CoveragePlan;
  readonly inbound: PathResult;
  readonly length: number;
  readonly energyJ: number;
}

/**
 * Plans a complete trip from the base to an ore field and back. Outbound and
 * inbound legs are separate A* searches because costs depend on direction:
 * the way back up the crater wall is not simply the way down reversed.
 *
 * @returns `null` if the field cannot be swept or reached.
 */
export function planMission(
  costmap: Costmap,
  base: WorldPoint,
  area: CoverageArea,
  options: { coverage?: CoverageOptions; path?: PathOptions } = {},
): MissionPlan | null {
  const coverage = planCoverage(costmap, area, options.coverage);
  if (!coverage) return null;
  const { grid } = costmap.field;
  const home = nearestNode(grid, base);
  const outbound = findPath(costmap, home, nearestNode(grid, coverage.path[0]), options.path);
  const inbound = findPath(costmap, nearestNode(grid, coverage.path[coverage.path.length - 1]), home, options.path);
  if (!outbound || !inbound) return null;
  return {
    outbound,
    coverage,
    inbound,
    length: outbound.length + coverage.length + inbound.length,
    energyJ: outbound.energyJ + coverage.energyJ + inbound.energyJ,
  };
}
