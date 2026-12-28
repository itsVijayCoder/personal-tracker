import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin"
import { playwright } from "@vitest/browser-playwright"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"
import { madeUpSecrets } from "./tests/helpers/secrets.mjs"

const inTheWorker = [
  "worker/**/*.test.ts",
  "src/{platform,server}/**/*.test.ts",
  "src/modules/*/infrastructure/**/*.test.ts",
  "tests/worker/**/*.test.ts",
]

const inTheBrowser = [
  "src/app/**/*.test.tsx",
  "src/components/**/*.test.{ts,tsx}",
  "src/client/**/*.test.tsx",
  "src/modules/*/ui/**/*.test.tsx",
]

// Wrangler looks for them here, and warns about each file of tests when they are missing.
Object.assign(process.env, madeUpSecrets)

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
          entries: [
            "src/{components,client}/**/*.{ts,tsx}",
            "src/app/**/*.test.tsx",
            "src/modules/*/ui/**/*.{ts,tsx}",
            "tests/helpers/*.tsx",
          ],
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
        plugins: [
          cloudflareTest({
            wrangler: { configPath: "wrangler.jsonc" },
            miniflare: { bindings: madeUpSecrets },
          }),
        ],
        test: {
          name: "worker",
          include: process.env.LIMITS === undefined ? inTheWorker : ["tests/worker/limits.ts"],
          setupFiles: ["tests/worker/migrate.ts"],
          // As long as a click may take in the browser. What is slow is found by the limits test.
          testTimeout: 15_000,
          provide: { migrations: await readD1Migrations("migrations") },
        },
      },
    ],
  },
})
