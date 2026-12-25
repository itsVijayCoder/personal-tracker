# 0005 Routes and money rules are written once and run on both sides

Accepted, 25 December 2026

## Context

The figure has to move while a finger drags and before the server answers. The form, the route and the database must agree on what is valid. Hono can share types with the browser, but only by importing the server.

## Decision

Each module's `domain` holds its rules, Zod schemas and route contracts. It has no framework code, so the browser and the Worker import the same files. `defineRoute` and `call` both take a contract.

## Consequences

- A preview and the saved result cannot differ.
- The browser needs the facts, so Home sends a compact `MoneySnapshot` and not finished figures.
- `domain` counts towards the download. The build check limits its size.
- Reads that add up many rows group in SQL and finish with `effect`, so the rule is never copied into SQL.
