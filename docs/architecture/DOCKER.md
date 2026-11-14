# Docker and local development

## Local Windows development

PostgreSQL is installed directly on the Windows host and is not run inside Docker. The API uses `localhost` when running locally. When the NestJS app runs inside Docker Desktop, it must use `host.docker.internal`.

Example connection strings:

- Local app: `postgresql://USERNAME@localhost:5432/nuvora?schema=public`
- Dockerized app: `postgresql://USERNAME@host.docker.internal:5432/nuvora?schema=public`

## Docker Compose

`docker-compose.yml` manages:

- `web` for Next.js
- `api` for NestJS
- `redis` as an optional support service

PostgreSQL is intentionally excluded to respect the local-host strategy.

## Common commands

```bash
pnpm install
pnpm dev
pnpm --filter @nuvora/api start:dev
pnpm --filter @nuvora/web dev
docker compose up --build
docker compose down
```
