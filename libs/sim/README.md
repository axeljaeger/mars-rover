# sim

Framework-free game simulation on top of `@mars-rover/terrain`. No Angular, Nest
or Babylon imports: the page runs it in a Web Worker today, the server can run
the same code later (server-authoritative simulation).

- `base-layout.ts` – the starting base around the landed ship: lander, refinery,
  solar fields, battery storage, landing pad. Building placements in the asset
  frame of the Blender scripts (`toWorld()`), charging dock and the refinery's
  drive-through lane, footprints as costmap obstacles (`addBuildingObstacles()`).
- `harvester-sim.ts` – `HarvesterSim`: one harvester shuttling between charger,
  ore field and refinery, with a live traction battery.
  - Driving energy comes only from the battery, charged only at the ship. The
    vehicle's own solar panel keeps electronics alive; it never drives the wheels.
  - Return reserve: one `computeReturnField()` (Dijkstra from the refinery) gives
    the energy home from every node, scaled by the current mass (a full bin makes
    the climb out of the crater dearer) and `reserveFactor`. Below it, the
    harvester turns back – checked on every step at no cost.
  - Trips end on reserve, full bin, swept layer or exhausted field; the next
    trip resumes the meander where the last one stopped.
  - Deterministic: same site, spec and `advance()` calls give the same state.
    Events are data (`SimEvent`), the UI words them.

Run the tests with `pnpm nx test sim` (about 15 s: every trip plans routes with A*).
