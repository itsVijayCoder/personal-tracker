import { cloudflareTest } from "@cloudflare/vitest-plugin"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

const inTheWorker = [
  "worker/**/*.test.ts",
  "src/{platform,server}/**/*.test.ts",
  "src/modules/*/infrastructure/**/*.test.ts",
]

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("src", import.meta.url)) },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          include: ["{src,scripts,tests}/**/*.test.ts"],
          exclude: inTheWorker,
        },
      },
      {
        extends: true,
        plugins: [cloudflareTest({ wrangler: { configPath: "wrangler.jsonc" } })],
        test: { name: "worker", include: inTheWorker },
      },
    ],
  },
})
