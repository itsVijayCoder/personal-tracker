import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"
import { outWith } from "../tests/helpers/out-folder"
import { writeHeaders } from "./build-headers.mjs"

const page = (script: string) =>
  `<html><head><script src="/_next/a.js" async=""></script></head><body><script>${script}</script></body></html>`

/** Reads a _headers file back into its rules. */
function rulesIn(out: string) {
  const blocks = readFileSync(join(out, "_headers"), "utf8").trim().split("\n\n")
  return new Map(
    blocks.map((block) => {
      const [address = "", ...lines] = block.split("\n")
      const headers = lines.map((line) => line.trim().split(/: (.*)/s, 2) as [string, string])
      return [address, Object.fromEntries(headers)] as const
    }),
  )
}

it("gives each page the hashes of its own inline scripts", () => {
  const out = outWith({ "index.html": page("one()"), "money/accounts.html": page("two()") })
  writeHeaders(out)
  const rules = rulesIn(out)
  // printf 'one()' | openssl dgst -sha256 -binary | base64
  const one = "'sha256-HR7iaask9daLMRRskMI++QeJtjWDOjyPA6lGzYGzKW4='"
  expect(rules.get("/")?.["Content-Security-Policy"]).toContain(`script-src 'self' ${one};`)
  expect(rules.get("/money/accounts")?.["Content-Security-Policy"]).not.toContain(one)
})

it("allows nothing from outside, no frames and no inline scripts", () => {
  const out = outWith({ "index.html": page("one()") })
  writeHeaders(out)
  const rule = rulesIn(out).get("/")
  const policy = rule?.["Content-Security-Policy"] ?? ""
  expect(policy).toContain("default-src 'self'")
  expect(policy).toContain("connect-src 'self'")
  expect(policy).toContain("frame-ancestors 'none'")
  expect(policy).not.toContain("unsafe")
  expect(rule?.["X-Content-Type-Options"]).toBe("nosniff")
  expect(rule?.["Referrer-Policy"]).toBe("no-referrer")
  const allowed = (rule?.["Permissions-Policy"] ?? "").match(/[\w-]+(?==\(self\))/g)
  expect(allowed).toEqual(["publickey-credentials-get", "publickey-credentials-create"])
})

it("writes the address that Cloudflare serves a file at", () => {
  const out = outWith({
    "index.html": "",
    "money.html": "",
    "money/index.html": "",
    "404.html": "",
  })
  writeHeaders(out)
  expect([...rulesIn(out).keys()].sort()).toEqual(["/", "/404", "/_next/*", "/money", "/money/"])
})

it("puts the policy into the page for unknown addresses, which no rule can match", () => {
  const out = outWith({ "404.html": page("one()"), "index.html": page("one()") })
  writeHeaders(out)
  const html = readFileSync(join(out, "404.html"), "utf8")
  const meta = html.indexOf('<meta http-equiv="Content-Security-Policy"')
  expect(meta).toBeGreaterThan(0)
  expect(meta).toBeLessThan(html.indexOf("<script"))
  // A browser ignores frame-ancestors here, and says so in the console.
  expect(html).not.toContain("frame-ancestors")
  expect(readFileSync(join(out, "index.html"), "utf8")).not.toContain("http-equiv")
})

it("fails when there is nothing to protect", () => {
  expect(() => {
    writeHeaders(mkdtempSync(join(tmpdir(), "out-")))
  }).toThrow()
})
