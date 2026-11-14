# NUVORA Architecture Overview

## Monorepo structure

- `apps/web`: Next.js storefront and admin surface.
- `apps/api`: NestJS REST API with modular monolith architecture.
- `packages/database`: centralized Prisma schema, Prisma Client, migrations, and seed.
- `packages/contracts`: shared API contracts used between the app and backend.
- `packages/types`: shared domain types.
- `packages/validation`: reusable validation helpers.
- `packages/ui`: optional shared UI primitives.
- `packages/config`: configuration presets.
- `packages/utils`: framework-agnostic helpers.

## Responsibilities

The frontend is responsible for rendering experiences and calling the API. It does not touch the database or Prisma. The backend owns all business logic, database access, and entity validation. Shared packages enforce boundaries and reduce duplication.

## Data flow

1. Next.js app calls the NestJS API over HTTP.
2. API controllers validate input and coordinate services.
3. Services call Prisma through the shared database client.
4. Database models are never exposed directly to the frontend.

## Dependency boundaries

- Web -> API -> Prisma
- Shared packages -> no database access from the frontend
- Backend modules must not depend on web application code
