import { defineConfig } from "drizzle-kit"

export default defineConfig({
  dialect: "sqlite",
  schema: ["src/platform/database/schema/settings.ts", "src/platform/database/schema/commit.ts"],
  out: "migrations",
})
