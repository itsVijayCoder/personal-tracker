import { randomBytes } from "node:crypto"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { outWith } from "../tests/helpers/out-folder"
import { problemsIn } from "./check-build.mjs"

const page = '<html><head></head><body><script src="/_next/a.js" async=""></script></body></html>'
const good = {
  "index.html": page,
  "_next/a.js": "start()",
  _headers: "/\n  X: y\n\n/_next/*\n  X: y\n",
}
// Random text hardly compresses, so its size is known.
const kilobytes = (size: number) => randomBytes(size * 512).toString("hex")

function problems(change: Record<string, string> = {}, side: Record<string, string> = {}) {
  const beside = outWith({
    "worker/index.js": "export default {}",
    "wrangler.jsonc": "{}",
    ...side,
  })
  return problemsIn({
    out: outWith({ ...good, ...change }),
    worker: join(beside, "worker"),
    config: join(beside, "wrangler.jsonc"),
  })
}

it("has nothing to say about a good build", () => {
  expect(problems()).toEqual([])
})

it("does not take the signs of a script for an amount", () => {
  const script = 'text.replace(/(a)(b)/, "$2$1"); push([1,"$10"]); const Rs1 = 0'
  const html = `${page}<script>${script}</script>`
  expect(problems({ "index.html": html, "_next/a.js": script })).toEqual([])
})

describe("fails when", () => {
  it.each<[string, Record<string, string>, RegExp]>([
    [
      "a page loads too much script",
      { "_next/a.js": kilobytes(620) },
      /first load of \/ is 3\d\d KB/,
    ],
    [
      "a header line is too long",
      { _headers: `/\n  X: ${"y".repeat(1900)}\n` },
      /_headers, line 2.*1,?905 characters/,
    ],
    ["there is a source map", { "_next/a.js.map": "{}" }, /a\.js\.map.*source map/],
    ["a script names a source map", { "_next/a.js": "//# sourceMappingURL=a" }, /source map/],
    ["the clock of the tests is in it", { "_next/a.js": "FIXED_NOW" }, /a\.js.*FIXED_NOW/],
    ["the gallery is in it", { "gallery.txt": "" }, /gallery/],
    ["a part of the gallery is in it", { "gallery/money.txt": "" }, /gallery/],
    ["an amount is in a page", { "index.html": `${page}<p>₹570</p>` }, /index\.html.*amount/],
    [
      "an amount is split over elements",
      { "index.html": `${page}<p>−<small>₹</small><!-- -->1,570</p>` },
      /index\.html.*amount/,
    ],
    ["an amount is in Rs", { "index.html": `${page}<p>Rs570.50</p>` }, /index\.html.*amount/],
    ["an amount is in dollars", { "index.html": `${page}<p>$570.50</p>` }, /index\.html.*amount/],
    ["an amount is in euros", { "index.html": `${page}<p>€ 570</p>` }, /index\.html.*amount/],
    [
      "an amount is in a field",
      { "index.html": `${page}<input value="₹570.50"/>` },
      /index\.html.*amount/,
    ],
    ["an amount in Rs is in a script", { "_next/a.js": 'show("Rs 1,570")' }, /a\.js.*amount/],
    ["an amount in dollars is in a script", { "_next/a.js": 'show("$570.50")' }, /a\.js.*amount/],
    ["an amount is in a script", { "_next/a.js": 'show("₹ 570")' }, /a\.js.*amount/],
    ["a page has no rule for its headers", { "money.html": page }, /\/money.*no rule/],
    ["two rules match one page", { _headers: "/\n  X: y\n\n/*\n  X: y\n" }, /\/ .*2 rules/],
    [
      "there are more rules than Cloudflare reads",
      { _headers: ["/", ...Array.from({ length: 100 }, (_, n) => `/${n}`)].join("\n  X: y\n\n") },
      /101 rules/,
    ],
  ])("%s", (_, change, message) => {
    expect(problems(change)).toEqual([expect.stringMatching(message)])
  })

  it("the Worker is too large", () => {
    const side = { "worker/index.js": kilobytes(2100) }
    expect(problems({}, side)).toEqual([expect.stringMatching(/Worker.*KB/)])
  })

  it("the Worker is small, unlike the source map beside it", () => {
    expect(problems({}, { "worker/index.js.map": kilobytes(2100) })).toEqual([])
  })

  it("the real configuration stops the clock", () => {
    const side = { "wrangler.jsonc": '{ "vars": { "FIXED_NOW": "" } }' }
    expect(problems({}, side)).toEqual([expect.stringMatching(/wrangler\.jsonc.*FIXED_NOW/)])
  })
})
