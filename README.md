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
