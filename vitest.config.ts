import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin"
import { playwright } from "@vitest/browser-playwright"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

const inTheWorker = [
  "worker/**/*.test.ts",
  "src/{platform,server}/**/*.test.ts",
  "src/modules/*/infrastructure/**/*.test.ts",
  "tests/worker/**/*.test.ts",
]

const inTheBrowser = ["src/components/**/*.test.{ts,tsx}"]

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
          exclude: [...inTheWorker, ...inTheBrowser],
        },
      },
      {
        extends: true,
        // next/link asks Next.js for its settings, which a browser without Next.js does not have.
        define: { "process.env": {} },
        // Found again before each run. A package found halfway would load the page again.
        optimizeDeps: {
          force: true,
          entries: ["src/components/**/*.{ts,tsx}", "tests/helpers/show.tsx"],
        },
        test: {
          name: "browser",
          include: inTheBrowser,
          setupFiles: ["tests/helpers/show.tsx"],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: "chromium", viewport: { width: 390, height: 844 } }],
            screenshotFailures: false,
          },
        },
      },
      {
        extends: true,
        plugins: [cloudflareTest({ wrangler: { configPath: "wrangler.jsonc" } })],
        test: {
          name: "worker",
          include: inTheWorker,
          setupFiles: ["tests/worker/migrate.ts"],
          provide: { migrations: await readD1Migrations("migrations") },
        },
      },
    ],
  },
})
