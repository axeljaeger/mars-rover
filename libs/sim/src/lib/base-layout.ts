import { nodeCount, nodeToWorld, toCoord, type GridSpec, type WorldPoint } from '@mars-rover/terrain';

/** The building types of the base; each has one 3D model. */
export type BuildingKind = 'lander' | 'refinery' | 'solar' | 'battery' | 'landingPad';

/**
 * A building on the map. Its model is authored in the asset frame of the
 * Blender scripts (x, y horizontal, z up); `yaw` turns that frame so that
 * asset +x points to world `(cos yaw, sin yaw)` in (x, z).
 */
export interface Building {
  readonly id: string;
  readonly kind: BuildingKind;
  readonly at: WorldPoint;
  readonly yaw: number;
  /** Impassable rectangle in the asset frame: [xMin, xMax, yMin, yMax] in metres. */
  readonly footprint: readonly [number, number, number, number];
}

/** Where the harvester charges: parked on the ship's charging pad, facing the ship. */
export interface Dock {
  readonly at: WorldPoint;
  /** Clear ground in front of the pad; the harvester reverses out to here. */
  readonly approach: WorldPoint;
}

/** Drive-through unloading: up the ramp at `entry`, tip on the `deck`, down at `exit`. */
export interface UnloadStation {
  readonly entry: WorldPoint;
  readonly deck: WorldPoint;
  readonly exit: WorldPoint;
}

export interface BaseLayout {
  readonly buildings: readonly Building[];
  readonly dock: Dock;
  readonly unload: UnloadStation;
  /** Where idle harvesters wait for orders, clear of the bay and the ramps; one per harvester. */
  readonly parking: readonly WorldPoint[];
}

/** Asset frame → world: rotate by `yaw`, then move to `at`. */
export function toWorld(building: Pick<Building, 'at' | 'yaw'>, x: number, y: number): WorldPoint {
  const c = Math.cos(building.yaw);
  const s = Math.sin(building.yaw);
  return { x: building.at.x + c * x - s * y, z: building.at.z + s * x + c * y };
}

/**
 * Lays out the starting base around the landed ship. `towards` is where the
 * work is (the crater): the charging pad and the refinery ramp face it, so the
 * harvester's daily loop – refinery, charger, out – stays short. Solar field,
 * battery storage and landing pad sit behind the ship.
 *
 * Positions are in a base frame whose +x points at `towards`; the numbers
 * follow the conventions of the asset scripts (lander: charging bay at -y,
 * cargo ramp at +x; refinery: lane along x at y = 2.4, hopper at -y).
 */
export function layoutBase(ship: WorldPoint, towards: WorldPoint): BaseLayout {
  const frame = { at: ship, yaw: Math.atan2(towards.z - ship.z, towards.x - ship.x) };
  const place = (id: string, kind: BuildingKind, x: number, y: number, yawDeg: number, footprint: Building['footprint']) =>
    ({ id, kind, at: toWorld(frame, x, y), yaw: frame.yaw + (yawDeg * Math.PI) / 180, footprint }) satisfies Building;

  // Lander turned so its charging bay (-y) faces the crater; ramp to the side.
  const lander = place('lander', 'lander', 0, 0, 90, [-5.5, 10.5, -5.5, 5.5]);
  // Refinery turned half-way round: the harvester comes back from the crater and drives through
  // towards the ship (asset +x = base -x), the tipping side (asset -y) is on its right.
  const refinery = place('refinery', 'refinery', 8, -30, 180, [-4, 4, -6, 0]);
  const buildings: Building[] = [
    lander,
    refinery,
    place('solar-1', 'solar', -30, -16, 0, [-7, 7, -5, 5]),
    place('solar-2', 'solar', -30, 6, 0, [-7, 7, -5, 5]),
    place('battery', 'battery', -26, 28, 90, [-5, 5, -2.6, 2.6]),
    place('landing-pad', 'landingPad', 10, 32, 0, [-8.5, 8.5, -8.5, 8.5]),
  ];
  return {
    buildings,
    dock: { at: toWorld(lander, 0, -10), approach: toWorld(lander, 0, -24) },
    unload: { entry: toWorld(refinery, -16, 2.4), deck: toWorld(refinery, 0, 2.4), exit: toWorld(refinery, 16, 2.4) },
    // Beside the landing pad, towards the work: delivered harvesters roll off the pad and wait here.
    parking: [toWorld(frame, 30, 16), toWorld(frame, 30, 26), toWorld(frame, 30, 36)],
  };
}

/**
 * Marks every grid node under a building footprint as impassable. Returns a
 * new array; `obstacles` (e.g. the crater's boulders) is left untouched.
 */
export function addBuildingObstacles(grid: GridSpec, obstacles: Uint8Array, buildings: readonly Building[]): Uint8Array {
  const result = obstacles.slice();
  for (let n = 0; n < nodeCount(grid); n++) {
    const { i, j } = toCoord(grid, n);
    const p = nodeToWorld(grid, i, j);
    if (buildings.some((b) => isInside(b, p))) result[n] = 1;
  }
  return result;
}

function isInside(building: Building, p: WorldPoint): boolean {
  const dx = p.x - building.at.x;
  const dz = p.z - building.at.z;
  const c = Math.cos(building.yaw);
  const s = Math.sin(building.yaw);
  const x = c * dx + s * dz;
  const y = -s * dx + c * dz;
  const [x0, x1, y0, y1] = building.footprint;
  return x >= x0 && x <= x1 && y >= y0 && y <= y1;
}
