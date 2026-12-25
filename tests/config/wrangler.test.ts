import { expect, it } from "vitest"
import { unstable_readConfig } from "wrangler"

const config = unstable_readConfig({ config: "wrangler.jsonc" })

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

it("knows the address of the app as an origin, which browsers send without a slash", () => {
  const { APP_ORIGIN: origin } = config.vars
  expect(origin).toBe(new URL(origin as string).origin)
})
