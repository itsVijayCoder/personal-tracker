import next from "eslint-config-next/core-web-vitals"
import nextTypeScript from "eslint-config-next/typescript"
import boundaries from "eslint-plugin-boundaries"
import { defineConfig, globalIgnores } from "eslint/config"
import tseslint from "typescript-eslint"
import * as layers from "./lint/layers.mjs"
import * as own from "./lint/own-rules.mjs"

const app = ["src/**/*.{ts,tsx}", "worker/**/*.ts"]

/**
 * Refuses everything in own-rules.mjs but the checks named. ESLint keeps only the last entry of a
 * rule for a file, so each group below says what it leaves out, not what it adds.
 * @param {(keyof typeof own.checks)[]} leftOut
 */
const refuseAllBut = (...leftOut) => ({
  "no-restricted-syntax": /** @type {["error", ...object[]]} */ ([
    "error",
    ...Object.entries(own.checks).flatMap(([name, check]) =>
      leftOut.some((left) => left === name) ? [] : check,
    ),
  ]),
})

export default defineConfig(
  globalIgnores([
    ".next/",
    ".wrangler/",
    "out/",
    "out-gallery/",
    "coverage/",
    "test-results/",
    "docs/",
    "next-env.d.ts",
    "worker-configuration.d.ts",
  ]),
  next,
  nextTypeScript,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      // The Worker has other globals than a browser, so its side is a project of its own.
      parserOptions: { project: ["tsconfig.json", "tsconfig.worker.json"] },
    },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    // eslint-plugin-react cannot find the version itself under ESLint 10.
    settings: { react: { version: "19.3" } },
    rules: {
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
  {
    files: app,
    plugins: { boundaries },
    settings: layers.settings,
    rules: { ...layers.rules, "no-restricted-imports": own.imports },
  },
  {
    files: ["tests/**/*.{ts,tsx}"],
    rules: refuseAllBut("behaviours", "html", "colours"),
  },
  {
    files: app,
    rules: refuseAllBut(),
  },
  {
    files: ["src/app/**/*.tsx", "src/app/manifest.ts"],
    rules: refuseAllBut("defaultExports"),
  },
  {
    files: ["worker/{index,proof}.ts"],
    rules: refuseAllBut("defaultExports"),
  },
  {
    files: ["src/platform/clock.ts", "src/client/clock.ts"],
    rules: refuseAllBut("time"),
  },
  {
    files: ["src/modules/money/domain/behaviours/**"],
    rules: refuseAllBut("behaviours"),
  },
)
