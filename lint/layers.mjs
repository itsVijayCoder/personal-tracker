/**
 * The import table of docs/engineering/architecture.md, "Who may import what", one entry per row.
 *
 * `imports` names the layers a layer may reach. `/types` after a name allows types only.
 * `packages` limits what may come from npm and from the platform.
 */
import { fileURLToPath } from "node:url"

/** @typedef {{ folder: string, imports: string[], packages: { only: string[] } | { except: string[] } }} Layer */

const react = ["react", "react-dom", "next"]
const server = ["hono", "drizzle-orm", "cloudflare:*"]

/** @satisfies {Record<string, Layer>} */
const layers = {
  shared: {
    folder: "src/shared",
    imports: [],
    packages: { only: ["zod"] },
  },
  domain: {
    folder: "src/modules/*/domain",
    imports: ["shared", "domain"],
    packages: { only: ["zod"] },
  },
  application: {
    folder: "src/modules/*/application",
    imports: ["shared", "domain", "application"],
    packages: { only: ["zod"] },
  },
  infrastructure: {
    folder: "src/modules/*/infrastructure",
    imports: ["shared", "domain", "own application/types", "platform"],
    packages: { except: [...react, "hono"] },
  },
  ui: {
    folder: "src/modules/*/ui",
    imports: ["shared", "domain", "components", "client", "ui"],
    packages: { except: server },
  },
  components: {
    folder: "src/components",
    imports: ["shared"],
    packages: { except: server },
  },
  client: {
    folder: "src/client",
    imports: ["shared", "domain"],
    packages: { except: server },
  },
  platform: {
    folder: "src/platform",
    imports: ["shared", "domain/types"],
    packages: { except: [...react, "hono"] },
  },
  server: {
    folder: "src/server",
    // Its container.ts reaches infrastructure too, see containerPolicy.
    imports: ["shared", "platform", "domain", "application"],
    packages: { except: [...react, "drizzle-orm"] },
  },
  app: {
    folder: "src/app",
    imports: ["shared", "components", "client", "ui"],
    packages: { except: server },
  },
  worker: {
    folder: "worker",
    imports: ["server"],
    packages: { except: [...react, "drizzle-orm"] },
  },
}

const ownModule = { module: "{{ from.element.captured.module }}" }

/**
 * A folder of a module is entered through its index.ts only.
 * @param {string} type
 */
const frontDoor = (type) =>
  layers[/** @type {keyof typeof layers} */ (type)].folder.startsWith("src/modules/")
    ? { fileInternalPath: ["index.ts", "index.tsx"] }
    : {}

/**
 * Turns "own application/types" into the selector that the plugin reads.
 * @param {string} entry
 */
function target(entry) {
  const [name = "", only] = entry.replace(/^own /, "").split("/")
  return {
    to: {
      element: {
        type: name,
        ...frontDoor(name),
        ...(entry.startsWith("own ") && { captured: ownModule }),
      },
    },
    ...(only === "types" && { dependency: { kind: "type" } }),
  }
}

/** @param {Layer["packages"]} packages */
const packagePolicy = (packages) =>
  "only" in packages
    ? { allow: { to: { module: { origin: "external", source: packages.only } } } }
    : {
        allow: { to: { module: { origin: "external" } } },
        disallow: { to: { module: { origin: "external", source: packages.except } } },
      }

const policies = Object.entries(layers).flatMap(([type, { imports, packages }]) => [
  ...(imports.length > 0
    ? [{ from: { element: { type } }, allow: imports.map((entry) => target(entry)) }]
    : []),
  { from: { element: { type } }, ...packagePolicy(packages) },
])

/** One file joins use cases to real ports, so that a route cannot go around its use case. */
const containerPolicy = {
  from: { file: { categories: "container" } },
  allow: target("infrastructure"),
}

/** What a test may use on top of what its folder may. */
const testPolicy = {
  from: { file: { categories: "test" } },
  allow: [
    { to: { element: { type: "tests" } } },
    { to: { module: { origin: ["external", "core"] } } },
  ],
}

export const settings = {
  "import/resolver": [{ [fileURLToPath(new URL("resolve-import.mjs", import.meta.url))]: {} }],
  "boundaries/files": [
    { pattern: "**/*.test.{ts,tsx}", category: "test" },
    { pattern: "src/server/container.ts", category: "container" },
  ],
  "boundaries/elements": [
    ...Object.entries(layers).map(([type, { folder }]) => ({
      type,
      pattern: folder,
      partialMatch: false,
      ...(folder.includes("*") && { capture: ["module"] }),
    })),
    { type: "tests", pattern: "tests", partialMatch: false },
  ],
}

/** @type {import("eslint").Linter.RulesRecord} */
export const rules = {
  "boundaries/no-unknown-files": "error",
  "boundaries/dependencies": [
    "error",
    {
      default: "disallow",
      checkAllOrigins: true,
      checkUnknownLocals: true,
      message:
        "{{ from.element.types.[0] }} may not import {{ dependency.source }}. See 'Who may import what' in docs/engineering/architecture.md.",
      policies: [...policies, containerPolicy, testPolicy],
    },
  ],
}
