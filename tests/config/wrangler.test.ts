import { expect, it } from "vitest"
import { unstable_readConfig } from "wrangler"

const config = unstable_readConfig({ config: "wrangler.jsonc" })
const proof = unstable_readConfig({ config: "wrangler.jsonc", env: "proof" })

it("keeps only our own log lines", () => {
  expect(config.observability).toEqual({
    redact_query_string: true,
    logs: { enabled: true, invocation_logs: false },
    traces: { enabled: false },
    issues: { enabled: false },
  })
})

it("runs code for /api only, and has no preview addresses", () => {
  expect(config.assets?.run_worker_first).toEqual(["/api/*"])
  expect(config.assets?.not_found_handling).toBe("404-page")
  expect(config.preview_urls).toBe(false)
})

it("looks after bills every half hour, as India is at a half hour of UTC", () => {
  expect(config.triggers.crons).toEqual(["*/30 * * * *"])
})

it("knows the address of the app as an origin, which browsers send without a slash", () => {
  const { APP_ORIGIN: origin } = config.vars
  expect(origin).toBe(new URL(origin as string).origin)
})

it("keeps the test Worker apart from the real one, and otherwise the same", () => {
  expect(proof.name).toBe("personal-tracker-proof")
  expect(config.name).toBe("personal-tracker")
  expect(proof.d1_databases[0]).toMatchObject({
    binding: "DB",
    database_name: "personal-tracker-proof",
  })
  expect(proof.vars.APP_ORIGIN).not.toBe(config.vars.APP_ORIGIN)
  expect({ ...proof.vars, APP_ORIGIN: "" }).toEqual({ ...config.vars, APP_ORIGIN: "" })
  for (const key of ["secrets", "assets", "observability", "preview_urls", "triggers"] as const) {
    expect(proof[key]).toEqual(config[key])
  }
})

it("holds nothing of the owner's test, which belongs to one computer", () => {
  expect(proof.vars.APP_ORIGIN).toBe("https://personal-tracker-proof.ACCOUNT.workers.dev")
  expect(proof.d1_databases[0]?.database_id).toMatch(/^[0-]+$/)
})
