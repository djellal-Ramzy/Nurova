# Database setup

## Installing PostgreSQL on Windows

1. Install PostgreSQL from the official PostgreSQL distribution.
2. Start the PostgreSQL service.
3. Create a database named `nuvora`.
4. Create a user with permissions to that database.

## Environment variables

In `.env`, configure:

```env
DATABASE_URL=postgresql://USERNAME@localhost:5432/nuvora?schema=public
```

When the API runs in Docker Desktop, change the host portion to `host.docker.internal`.

## Prisma client generation

```bash
pnpm prisma:generate
```

## Migrations

```bash
pnpm prisma:migrate
```

## Seeding

```bash
pnpm prisma:seed
```

## Database extension notes

Use this package as the single source of truth for Prisma models. Extend `packages/database/prisma/schema.prisma` incrementally when new business modules are introduced.
