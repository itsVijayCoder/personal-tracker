import { applyD1Migrations, type D1Migration } from "cloudflare:test"
import { env } from "cloudflare:workers"
import { inject } from "vitest"

declare module "vitest" {
  interface ProvidedContext {
    migrations: D1Migration[]
  }
}

// Each file of tests starts with a database of its own.
await applyD1Migrations(env.DB, inject("migrations"))
