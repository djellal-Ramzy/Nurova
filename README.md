# NUVORA

NUVORA is a monorepo for a single-store e-commerce platform targeting the Algerian market.

## Stack

- Frontend: Next.js + App Router + TypeScript + Tailwind CSS
- Backend: NestJS + TypeScript + REST API + Swagger
- Database: PostgreSQL + Prisma ORM
- Monorepo: pnpm workspaces + Turborepo
- Containers: Docker for app containers and optional Redis

## Repository structure

- `apps/web`: storefront and admin frontend
- `apps/api`: NestJS API application
- `packages/*`: shared packages for database, contracts, types, validation, UI, configs, and utilities
- `docs/*`: architecture and operating documentation

## Initial setup

1. Install pnpm if needed:
   `corepack enable`
2. Install dependencies:
   `pnpm install`
3. Copy environment file:
   `copy .env.example .env`
4. Update PostgreSQL connection strings in `.env` for your Windows setup.

## Common commands

- Start all apps in development mode:
  `pnpm dev`
- Build all workspaces:
  `pnpm build`
- Run lint:
  `pnpm lint`
- Check TypeScript:
  `pnpm check-types`
- Format code:
  `pnpm format`
- Generate Prisma Client:
  `pnpm prisma:generate`
- Run Prisma migrations:
  `pnpm prisma:migrate`
- Seed database:
  `pnpm prisma:seed`

## Local PostgreSQL note

PostgreSQL runs on the Windows host machine, not inside Docker. Use `localhost` for direct local execution and `host.docker.internal` when the NestJS app runs in Docker and needs access to the host database.
