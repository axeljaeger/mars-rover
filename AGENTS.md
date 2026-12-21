# Mars Rover Agent Guide

This file is the working map for Codex sessions in this repository. Keep it current when architecture, commands, or workflow changes.

## Project Shape

- Nx workspace with an Angular frontend in `apps/mars-rover`.
- NestJS backend in `apps/mars-rover-backend`.
- Generated TypeScript API client in `libs/mars-rover-api`.
- Design system in `libs/ui` (`@mars-rover/ui`): tokens, self-hosted fonts, chamfer mixin and the `.hud-*` primitives (`libs/ui/src/styles`), plus typed directives (`hudButton`, `hudPanel`). Stories under "Design System" in the app's Storybook. Never hand-roll `clip-path` chamfers in components: use `.hud-chamfer` / the `chamfer` mixin, which keeps the border on the cut corners.
- Framework-free terrain model in `libs/terrain` (`@mars-rover/terrain`): grid, height field, slopes, direction-dependent costmap. No Angular/Nest/Babylon imports there. Debug view for it: `/lab/crater` (`apps/mars-rover/src/app/terrain-lab/`, client-rendered, no backend needed).
- Framework-free game simulation in `libs/sim` (`@mars-rover/sim`): base layout around the lander and `HarvesterSim` (charge → out → meander sweep → refinery → dock, live battery with return reserve). `/lab/crater` runs it in a Web Worker (`harvester-run.worker.ts`, configured via `webWorkerTsConfig`); the page only renders snapshots.
- Missions: data in `libs/sim/src/lib/missions.ts` (`MissionSpec`: map as `{ kind: 'plain' | 'crater', ... }` for `generatePlain()`/`generateCrater()` in `libs/terrain` with hand-placed ore, goal, par time/energy for the stars), `createMissionSite()` builds the same site everywhere, `MissionRun` wraps the harvesters and the base's `PowerGrid` (ship generation + small store, solar fields, battery storage; the charger draws from it), pays credits for delivered ore, takes commands (`assign(harvesterId, fieldId)`, `move(harvesterId, to)`, `build(kind)` on the layout's reserved plots, `orderHarvester()` once the landing pad stands) and scores. The page plays at the mission's `timeScale` (simulated s per real s; clock in real m:ss, only pause/play/fast forward). Several `HarvesterSim`s share one `ChargingBay` (queue at the approach), the ore and the sweep cursors; ore lies in grid cells (`OreCells` in `libs/terrain/src/lib/ore.ts`: `layOre(site)` lays each field as a noisy blob). Harvesters work a field cell by cell in `harvestOrder()` (CNC raster from the corner nearest the refinery), plan each trip ahead as far as bin and battery allow, claim those cells (shared `claims` map) and go straight back from the refinery when the battery still covers half a bin; scraping costs `digKJPerKg` on top of driving. The canvas draws the ore left as wireframe columns and the selected harvester's planned cells in the accent colour; idle harvesters wait at `layout.parking`. Page `/mission/:missionId` (`apps/mars-rover/src/app/mission/`) runs it in `mission-play.worker.ts`; the page plans route previews itself from the harvester's position (`findPath(..., { recordExpanded: true })` feeds the A* search overlay, which fades after a few seconds). Orders to a point no route reaches (cliff, rock, building) are refused with a `noRoute` event. `MISSIONS` is the playing order: the start page and the "next mission" link follow it. Controls work without right click: tap a harvester to select it (card above it), then tap a field or the ground.
- 3D models: Blender scripts in `tools/assets/` (see its README), optimised GLBs in `apps/mars-rover/public/models/`. Asset frame = Blender x/y; `loadModel()` in `terrain-lab/base-models.ts` maps it onto the scene.
- Backend exposes Swagger/OpenAPI at `http://localhost:3001/api/docs` and JSON at `http://localhost:3001/docs-json`.
- Frontend dev server proxies `/api/**` to `http://localhost:3001` via `apps/mars-rover/src/proxy.conf.js`.
- Map editor canvas uses Babylon.js in `apps/mars-rover/src/app/static-objects-editor-canvas/StaticObjectsEditorCanvas.ts`; shared engine/GLB helpers live in `apps/mars-rover/src/app/babylon/`.
- Backend map assets (GLB, SVG preview) and the simulation are pure modules under `apps/mars-rover-backend/src/app/static-objects/{map,simulation}` with vitest unit tests.
- Server state (map documents) is loaded by router resources in `apps/mars-rover/src/app/static-objects/static-objects.resources.ts` (`withRouterResources()`).
- Editor UI state and commands live in the component-level signal store `apps/mars-rover/src/app/static-objects-editor/StaticObjectsEditorStore.ts`; commands `reload()` the route resource instead of caching documents.

## Local Development

1. Install dependencies with `pnpm install`.
2. Start MongoDB with `pnpm dev:db`.
3. Start backend and frontend together with `pnpm dev`.

Useful URLs:

- Frontend: `http://localhost:4200`
- Backend API: `http://localhost:3001/api`
- Swagger UI: `http://localhost:3001/api/docs`
- Mongo Express: `http://localhost:8081`
- Storybook: `http://localhost:4400`

## Commands

- `pnpm dev`: serve frontend and backend in parallel.
- `pnpm dev:db`: start MongoDB and Mongo Express from Docker Compose.
- `pnpm dev:frontend`: serve only the Angular app.
- `pnpm dev:backend`: serve only the Nest app.
- `pnpm build`: build frontend, backend, and API library.
- `pnpm lint`: lint all workspace projects.
- `pnpm test`: run unit tests (backend + shared lib, vitest).
- `pnpm storybook`: run frontend Storybook (app components + design system).
- `pnpm build:storybook`: static Storybook build (runs in CI). `.github/workflows/chromatic.yml` publishes it to Chromatic per PR and for main (secret `CHROMATIC_PROJECT_TOKEN`); Chromatic's PR checks link the hosted Storybook and the visual diff review.
- `pnpm generate:api`: regenerate `libs/mars-rover-api` from the running backend OpenAPI spec.

## WebMCP

- Pages register agent tools with `registerWebMcpTools(defineTool({...}))` from `apps/mars-rover/src/app/webmcp/webmcp-tool.ts`, in files named `*.webmcp.ts` next to the page.
- Tool input is a zod schema (reuse shared API schemas where possible); tools call store/API methods, never manipulate the DOM.

## API Contract & Validation

- Request/response contracts are zod schemas in `libs/mars-rover-shared/src/lib/static-objects.schemas.ts`. Do not add class-validator DTOs.
- Backend: pass the schema to the parameter decorator (`@Body({ schema })`, `@Param('id', { schema })`); the global `StandardSchemaValidationPipe` validates it. Document responses with `@ApiOkResponse({ standardSchema })`. `.meta({ id })` names the OpenAPI component.
- Frontend: reuse the same schema in signal forms with `validateStandardSchema()`.

## API Client Workflow

When backend DTOs/controllers change:

1. Start MongoDB and backend.
2. Run `pnpm generate:api`.
3. Review generated changes in `libs/mars-rover-api`.
4. Update frontend imports/usages from `@mars-rover-api` as needed.

## Collaboration Notes

- Treat modified files as user work unless this session created the change.
- Prefer small, focused edits that match the existing Angular/Nest/Nx style.
- Use generated API client functions from `@mars-rover-api` instead of hand-written frontend fetch calls.
- Keep canvas/Babylon lifecycle changes especially careful: verify render loop cleanup, mesh disposal, thin instance mappings, and signal effects.
- For frontend changes, run or at least type/build-check the affected project. For visual canvas changes, start the app and verify in the browser when practical.
- Avoid committing generated API changes unless they directly follow a backend contract change in the same task.

## HTTPS Hosting

- `docker compose up -d --build proxy` serves the single frontend at `https://localhost/` with HTTP/2 enabled and HTTP/1.1 fallback.
- Angular uses the default base href `/`; nginx proxies the frontend and `/api/` on the same origin.
- HTTP on `localhost:80` redirects to HTTPS, preserving the path; `PROXY_HTTP_PORT` configures that HTTP port.
- `proxy-certs` generates a local self-signed certificate in the `proxy_certs` volume. Upstream Node/API connections use HTTP/1.1.

## Public CI

- `.github/workflows/ci.yml` runs lint/build and Compose/Playwright E2E checks.
- `compose.test.yml` and `tests/e2e/nginx.conf` are local/CI test infrastructure.
- Run `pnpm test:e2e` against the running test stack; clean up with `docker compose -f compose.test.yml down -v`.
- Publishing requires both CI jobs and runs only on trusted pushes; production deployment belongs in a private repository.

- Local HTTPS nginx configuration lives in `tools/local/nginx.conf`; root Compose ports bind to loopback. Do not add production deployment manifests or secrets here.

- Backend Docker builds use Nx `mars-rover-backend:prune` deployment output and official Node 24 Alpine bases. Maintain backend runtime dependencies in its package.json; never copy root node_modules into the runtime image.
