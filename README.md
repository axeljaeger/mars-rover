# Mars Rover Demo

An Nx workspace for building a Mars rover mission editor. The app has an Angular frontend, a NestJS backend, MongoDB persistence, and a generated TypeScript API client.

## What Is Here

- `apps/mars-rover`: Angular frontend with the mission list, mission editor, toolbar, and Babylon.js canvas.
- `apps/mars-rover-backend`: NestJS API for missions, intersections, and generated GLB map data.
- `libs/mars-rover-api`: generated client/types from the backend OpenAPI document.
- `docker-compose.yml`: MongoDB, Mongo Express, production-style frontend/backend containers, and nginx proxy.

## Prerequisites

- Node.js 24 and the pnpm version specified in `package.json`.
- pnpm.
- Docker, for local MongoDB.

## Quick Start

Install dependencies:

```sh
pnpm install
```

Start MongoDB:

```sh
pnpm dev:db
```

Start the frontend and backend:

```sh
pnpm dev
```

Open:

- Frontend: `http://localhost:4200`
- Backend API: `http://localhost:3001/api`
- Swagger UI: `http://localhost:3001/api/docs`
- Mongo Express: `http://localhost:8081`

## Common Commands

```sh
pnpm dev              # frontend + backend
pnpm dev:db           # MongoDB + Mongo Express
pnpm dev:frontend     # Angular only
pnpm dev:backend      # NestJS only
pnpm build            # build frontend, backend, and generated API lib
pnpm lint             # lint all projects
pnpm storybook        # component stories
pnpm generate:api     # regenerate API client from the running backend
```

The frontend dev server proxies `/api/**` to the backend using `apps/mars-rover/src/proxy.conf.js`.

## API Client Generation

The backend OpenAPI JSON is served from `http://localhost:3001/docs-json`. After changing backend DTOs or controllers:

```sh
pnpm dev:backend
pnpm generate:api
```

Then review the generated files in `libs/mars-rover-api`.

## WebMCP (AI agent tools)

Every page registers [WebMCP](https://developer.chrome.com/docs/ai/webmcp) tools via `document.modelContext.registerTool`, so a browser agent can drive the app through the same store/API calls as the UI:

| Page | Tools |
|---|---|
| `/maps` | `list_maps`, `create_map`, `open_map` |
| `/editor/:id` | `get_map`, `add_node`, `connect_nodes`, `delete_node`, `rename_map`, `start_simulation` |
| `/runtime/:id` | `get_vehicle_state`, `drive_to_node`, `stop_simulation` |

Tool inputs are zod schemas (partly the shared API schemas) that are converted to JSON Schema for the agent and validated again before execution. Tools are unregistered when their page is left. The API needs Chrome 160+ (or the WebMCP origin trial token for your domain); elsewhere the registration is a no-op. See `apps/mars-rover/src/app/webmcp/webmcp-tool.ts`.

## Configuration

The backend reads MongoDB from `MONGO_URL` and defaults to:

```sh
mongodb://localhost:27017/mars-rover
```

For Docker Compose, the API service uses:

```sh
mongodb://mongo:27017/mars-rover
```

## HTTPS hosting with HTTP/2

```sh
docker compose up -d --build proxy
```

Open https://localhost/. The frontend is built once with the default Angular
base href `/`. nginx enables HTTP/2 over HTTPS, with HTTP/1.1 fallback for clients
without HTTP/2 support. http://localhost:80 redirects to HTTPS and preserves
the requested path. Set `PROXY_HTTP_PORT` to change the HTTP redirect port.

The local self-signed certificate is generated automatically and stored in the
`proxy_certs` Docker volume. Accept the browser certificate warning or trust the
certificate locally. It is valid for 365 days; to replace it after expiry, remove
only the certificate volume after stopping the stack, preserving `mongo_data`.

The frontend and `/api/` share the HTTPS origin. nginx forwards to the Node/API
servers over HTTP/1.1. To check the client connection, enable the browser Network
panel's **Protocol** column (expect `h2`) or use an HTTP/2-enabled curl:

```sh
curl -kL --http2 -s -o /dev/null -w '%{http_version}\n' https://localhost/
```

For public hosting, set `NG_ALLOWED_HOSTS` to the public hostname or IP, alongside
local hosts, when starting Compose. For example:

```sh
NG_ALLOWED_HOSTS=localhost,127.0.0.1,rover.example.com docker compose up -d
```

The generated certificate is intended for localhost testing. Public hosting needs
a certificate matching its public hostname/IP to avoid browser certificate warnings.

## Public CI and full-stack tests

GitHub Actions runs lint/build and a disposable Compose stack on pull requests.
The test stack has its own MongoDB in temporary storage and binds only to localhost.
It contains no production credentials or hosting configuration.

Run the same tests locally (Docker required):

```sh
pnpm install --frozen-lockfile
npm install --prefix .playwright --no-package-lock --ignore-scripts @playwright/test@1.66.0
npm exec --prefix .playwright -- playwright install chromium
docker compose -f compose.test.yml up -d --build --wait --wait-timeout 180
pnpm test:e2e
docker compose -f compose.test.yml down -v
```

API tests cover the OpenAPI contract and mission create/rename/read/delete.
Chromium verifies that persisted mission data appears after a page reload.
Failure reports and container logs are retained in Actions for seven days.

After both CI jobs pass, pushes to `main` and `v*` tags publish Linux AMD64 images
to `ghcr.io/axeljaeger/mars-rover-frontend` and `ghcr.io/axeljaeger/mars-rover-api`.
Tags include `sha-<full commit SHA>`, `main`, or the release tag. Image digests
appear in the publishing job summary. Production should select image digests.
GHCR packages initially default to private; explicitly change package visibility
if anonymous public pulls are desired. Deployment stays in a separate private repository.

Repository settings to enable on GitHub:

- Require the `quality` and `e2e` checks on `main`; block force pushes and deletion.
- Enable Dependabot alerts/security updates, secret scanning, and push protection.
- Protect release tags so only maintainers can publish releases.

Dependabot checks application dependencies, Actions, Dockerfiles, and Compose weekly.

The root Compose file and `tools/local/nginx.conf` are localhost development fixtures only. The obsolete Docker-socket Traefik hosting manifest has been removed. Keep production domains, TLS configuration, credentials, orchestration manifests, and deployment automation exclusively in a separate private repository; this repository only publishes application images. No private deployment repository was created or modified by this change.

If localhost port 8080 is occupied, start the test stack with `E2E_PORT=18080 docker compose -f compose.test.yml up -d --build --wait` and run `E2E_BASE_URL=http://127.0.0.1:18080 pnpm test:e2e`.

## Backend deployment image

`Dockerfile.backend` uses official Node 24 Alpine build and runtime bases. The build runs `nx run mars-rover-backend:prune`, which generates a standalone package, pruned pnpm lockfile, install settings, and any workspace modules. A separate stage installs only that package's production dependencies; the final image runs as UID/GID 65532 and contains no workspace development dependencies. Keep `apps/mars-rover-backend/package.json` in sync when backend runtime imports change.

Both application images use official Node Alpine bases and require no DHI registry credentials. `BUILD_IMAGE` and `RUNTIME_IMAGE` build arguments allow testing other compatible Node 24 Alpine bases. DHI adoption is deferred until registry authentication is available.

Validation of this optimization: Nx deployment packaging and the optimized build using Node 24 Alpine overrides passed. The ARM64 image measures 344,646,263 bytes locally (about 345 MB, 81% below the original 1.77 GB). All service health checks and both API/browser tests passed with UID/GID 65532. These tested Node Alpine bases are now the defaults. Compressed registry size remains unverified.
