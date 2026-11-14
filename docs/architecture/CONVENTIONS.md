# Development conventions

## Naming

- Use kebab-case for directories and file names.
- Use camelCase for variables and functions.
- Use PascalCase for classes and components.

## Folder organization

- Frontend features own feature-specific folders.
- Backend modules are self-contained with controllers, services, DTOs, and index exports.
- Shared packages are framework-agnostic and reusable.

## TypeScript rules

- Use strict TypeScript.
- Prefer interfaces for data contracts in shared packages.
- Avoid duplicated domain types when Prisma or API contracts already exist.

## Module boundaries

- Frontend deals with UI, routing, and API calls.
- Backend owns business logic and database operations.
- Shared packages must not import app-specific code.

## API conventions

- Use REST endpoints that follow domain naming.
- Use DTO validation for API input.
- Use Swagger decorators for documentation.
