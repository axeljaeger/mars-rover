# terrain

Framework-free terrain model for the harvester: a regular grid, a height field
on it, slopes and a direction-dependent cost model. No Angular, Nest or Babylon
imports — the same code runs in the browser, on the server and in tests.

- `grid.ts` – grid spec (zod), index/world conversions, 8- and 16-neighbourhoods.
- `height-field.ts` – heights per node (`Float32Array`), bilinear sampling, JSON schema.
- `slope.ts` – per-node gradient and slope angle.
- `noise.ts` – seeded random numbers and value noise (deterministic maps).
- `crater.ts` – procedural crater map (zod params, ~1.5 km, ~270 m deep). Wall steepness varies around the rim (noise): mostly cliff, a few slumped stretches that are drivable but too steep head-on. Gullies on the cliffs, thermal erosion, boulder fields (`obstacles`), ore on the floor, levelled landing pad near the gentlest stretch.
- `erosion.ts` – thermal erosion (angle of repose).
- `costmap.ts` – vehicle profile and cost weights (zod), `evaluateMove()` with
  pitch/roll limits, energy and roughness, `costLowerBound()` for A*.
- `astar.ts` – `findPath()`: A* over (node, heading) states (16-neighbourhood, turn penalty) with the costmap's
  direction-dependent costs. It knows nothing about serpentines; they emerge
  because head-on moves down a ramp exceed the pitch limit.
- `coverage.ts` – `planCoverage()`: meander (boustrophedon) sweep of a disc-shaped
  ore field; tries lane directions and prices them with the vehicle model, so lanes
  follow the contour lines on a slope; lanes split around boulders, A* detours.
- `return-field.ts` – `computeReturnField()`: Dijkstra over reversed moves; cost, energy and next hop to one target from every node (the harvester's return reserve).
- `heap.ts` – binary min-heap shared by A* and Dijkstra.
- `mission.ts` – `planMission()`: out (A*), sweep, home (separate A*, costs are directional).
- `route-shape.ts` – `countSwitchbacks()`, used by tests to prove that they do.

Conventions: `x` = east, `z` = north, height = `y`, metres and degrees.

Run the tests with `pnpm nx test terrain`.
