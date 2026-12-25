import { describe, expect, it } from "vitest"
import { brokenRules } from "./lint"

const layerRules = (file: string, code: string) =>
  brokenRules(file, code, /^boundaries\/|no-restricted-imports$/)

const importOf = (source: string) => `import { thing } from "${source}"\nexport const x = thing\n`
const typeOf = (source: string) => `import type { Thing } from "${source}"\nexport type X = Thing\n`

interface Row {
  file: string
  allowed: string
  refused: string
}

/** One entry for each row of "Who may import what" in docs/engineering/architecture.md. */
const rows: Record<string, Row> = {
  shared: {
    file: "src/shared/x.ts",
    allowed: "zod",
    refused: "@/modules/money/domain",
  },
  domain: {
    file: "src/modules/money/domain/x.ts",
    allowed: "@/modules/timeline/domain",
    refused: "@/platform/clock",
  },
  application: {
    file: "src/modules/money/application/x.ts",
    allowed: "@/modules/timeline/application",
    refused: "@/modules/money/infrastructure",
  },
  infrastructure: {
    file: "src/modules/money/infrastructure/x.ts",
    allowed: "@/platform/clock",
    refused: "@/modules/money/ui",
  },
  ui: {
    file: "src/modules/money/ui/x.tsx",
    allowed: "@/modules/timeline/domain",
    refused: "@/platform",
  },
  components: {
    file: "src/components/patterns/x.tsx",
    allowed: "@/shared/money",
    refused: "@/modules/money/domain",
  },
  client: {
    file: "src/client/x.ts",
    allowed: "@/modules/money/domain",
    refused: "@/server/app",
  },
  platform: {
    file: "src/platform/x.ts",
    allowed: "@/shared/date",
    refused: "@/modules/money/application",
  },
  server: {
    file: "src/server/x.ts",
    allowed: "@/modules/money/application",
    refused: "@/modules/money/infrastructure",
  },
  app: {
    file: "src/app/money/x.tsx",
    allowed: "@/modules/money/ui",
    refused: "@/server/app",
  },
  worker: {
    file: "worker/x.ts",
    allowed: "@/server/app",
    refused: "@/platform/clock",
  },
}

describe("who may import what", () => {
  it.each(Object.entries(rows))("%s", async (_, { file, allowed, refused }) => {
    expect(await layerRules(file, importOf(allowed))).toEqual([])
    expect(await layerRules(file, importOf(refused))).toEqual(["boundaries/dependencies"])
  })

  it.each(Object.entries(rows))("%s cannot reach a refused folder another way", async (_, row) => {
    const { file, refused } = row
    expect(await layerRules(file, typeOf(refused))).toHaveLength(1)
    expect(await layerRules(file, `export * from "${refused}"\n`)).toHaveLength(1)
    expect(await layerRules(file, `export const x = import("${refused}")\n`)).toHaveLength(1)
  })
})

describe("types only", () => {
  it("lets infrastructure use the ports of its own application, and no code", async () => {
    const file = "src/modules/money/infrastructure/x.ts"
    expect(await layerRules(file, typeOf("@/modules/money/application"))).toEqual([])
    expect(await layerRules(file, importOf("@/modules/money/application"))).toHaveLength(1)
    expect(await layerRules(file, typeOf("@/modules/health/application"))).toHaveLength(1)
  })

  it("lets platform use the types of a domain, and no code", async () => {
    const file = "src/platform/x.ts"
    expect(await layerRules(file, typeOf("@/modules/money/domain"))).toEqual([])
    expect(await layerRules(file, importOf("@/modules/money/domain"))).toHaveLength(1)
  })
})

describe("the container", () => {
  it("is the only file that joins use cases to real ports", async () => {
    const reader = importOf("@/modules/money/infrastructure")
    expect(await layerRules("src/server/container.ts", reader)).toEqual([])
    expect(await layerRules("src/server/routes/money.ts", reader)).toHaveLength(1)
    expect(await layerRules("src/server/jobs/container.ts", reader)).toHaveLength(1)
  })

  it("uses the front door as well", async () => {
    const behind = importOf("@/modules/money/infrastructure/entry-reader")
    expect(await layerRules("src/server/container.ts", behind)).toHaveLength(1)
  })
})

describe("the front door of a module's folder", () => {
  const file = "src/modules/money/ui/x.tsx"

  it("refuses a file behind index.ts", async () => {
    expect(await layerRules(file, importOf("@/modules/timeline/domain/horizon"))).toHaveLength(1)
    expect(await layerRules(file, importOf("../domain/effect"))).toHaveLength(1)
  })

  it("leaves imports inside one folder alone", async () => {
    expect(await layerRules(file, importOf("./parts/row"))).toEqual([])
  })
})

describe("packages", () => {
  it.each([
    ["src/modules/money/domain/x.ts", "react"],
    ["src/modules/money/domain/x.ts", "next/link"],
    ["src/modules/money/domain/x.ts", "node:fs"],
    ["src/modules/money/application/x.ts", "hono"],
    ["src/modules/money/application/x.ts", "drizzle-orm"],
    ["src/shared/x.ts", "react"],
    ["src/modules/money/ui/x.tsx", "drizzle-orm/d1"],
    ["src/client/x.ts", "cloudflare:workers"],
    ["src/server/x.ts", "react"],
    ["src/server/x.ts", "drizzle-orm"],
  ])("%s cannot import %s", async (file, source) => {
    expect(await layerRules(file, importOf(source))).toHaveLength(1)
  })

  it.each([
    ["src/modules/money/domain/x.ts", "zod"],
    ["src/modules/money/domain/x.test.ts", "vitest"],
    ["src/modules/money/ui/x.tsx", "react"],
    ["src/platform/x.ts", "drizzle-orm/d1"],
    ["src/server/x.ts", "hono"],
  ])("%s can import %s", async (file, source) => {
    expect(await layerRules(file, importOf(source))).toEqual([])
  })

  it("cannot be reached through a relative path", async () => {
    const domain = "src/modules/money/domain/x.ts"
    expect(await layerRules(domain, importOf("../../../../node_modules/react"))).not.toEqual([])
    expect(await layerRules(domain, importOf("../ui"))).toHaveLength(1)
    const screen = "src/modules/money/ui/x.tsx"
    expect(await layerRules(screen, importOf("../../../../node_modules/hono"))).not.toEqual([])
  })
})

describe("test files", () => {
  it("may use the test helpers, and other files may not", async () => {
    const helper = importOf("../../../../tests/fixtures/people")
    expect(await layerRules("src/modules/money/domain/x.test.ts", helper)).toEqual([])
    expect(await layerRules("src/modules/money/domain/x.ts", helper)).toHaveLength(1)
  })

  it("follow the import table of the folder they are in", async () => {
    const file = "src/modules/money/domain/x.test.ts"
    expect(await layerRules(file, importOf("@/platform/clock"))).toHaveLength(1)
  })
})

it("refuses a file in a folder that the table does not know", async () => {
  expect(await layerRules("src/helpers/x.ts", "export const x = 1\n")).toEqual([
    "boundaries/no-unknown-files",
  ])
})
