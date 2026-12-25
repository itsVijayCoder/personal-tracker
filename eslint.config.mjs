import next from "eslint-config-next/core-web-vitals"
import nextTypeScript from "eslint-config-next/typescript"
import boundaries from "eslint-plugin-boundaries"
import { defineConfig, globalIgnores } from "eslint/config"
import tseslint from "typescript-eslint"
import * as layers from "./lint/layers.mjs"
import * as own from "./lint/own-rules.mjs"

const app = ["src/**/*.{ts,tsx}", "worker/**/*.ts"]

/**
 * ESLint keeps only the last entry for a rule, so every group of files names all its checks.
 * @param {{ selector: string, message: string }[][]} checks
 */
const refuse = (...checks) => ({
  "no-restricted-syntax": /** @type {["error", ...object[]]} */ (["error", ...checks.flat()]),
})

export default defineConfig(
  globalIgnores([
    ".next/",
    "out/",
    "coverage/",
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
    rules: { ...layers.rules, "no-restricted-imports": own.handWrittenMemo },
  },
  {
    files: ["tests/**/*.ts"],
    rules: refuse(own.time, own.defaultExports),
  },
  {
    files: app,
    rules: refuse(own.time, own.behaviours, own.html, own.defaultExports),
  },
  {
    files: ["src/**/*.tsx"],
    rules: refuse(own.time, own.behaviours, own.html, own.defaultExports, own.colours),
  },
  {
    files: ["src/app/**/*.tsx"],
    rules: refuse(own.time, own.behaviours, own.html, own.colours),
  },
  {
    files: ["worker/index.ts"],
    rules: refuse(own.time, own.behaviours),
  },
  {
    files: ["src/platform/clock.ts"],
    rules: refuse(own.behaviours, own.html, own.defaultExports),
  },
  {
    files: ["src/modules/money/domain/behaviours/**"],
    rules: refuse(own.time, own.html, own.defaultExports),
  },
)
