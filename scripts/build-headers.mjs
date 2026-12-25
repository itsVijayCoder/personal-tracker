/**
 * Writes out/_headers: one rule for each page, with the hashes of the scripts inside it.
 *
 * Cloudflare joins the headers of all rules that match an address, and a browser then applies both
 * policies. So no two rules may match the same address, and there is no rule for "everything else".
 * The page for unknown addresses carries its policy inside instead.
 */
import { createHash } from "node:crypto"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { readPages, unknownAddress } from "./pages.mjs"

const refusedFeatures = [
  "accelerometer",
  "autoplay",
  "bluetooth",
  "camera",
  "display-capture",
  "geolocation",
  "gyroscope",
  "hid",
  "magnetometer",
  "microphone",
  "midi",
  "payment",
  "serial",
  "usb",
]

const sameForAll = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": [
    "publickey-credentials-get=(self)",
    "publickey-credentials-create=(self)",
    ...refusedFeatures.map((feature) => `${feature}=()`),
  ].join(", "),
}

/** @param {string} html */
function inlineScriptHashes(html) {
  const scripts = html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>(.*?)<\/script>/gs)
  return [...scripts].map(
    ([, code = ""]) => `'sha256-${createHash("sha256").update(code).digest("base64")}'`,
  )
}

/** @param {string} html */
const policyFor = (html) =>
  [
    "default-src 'self'",
    ["script-src 'self'", ...new Set(inlineScriptHashes(html))].join(" "),
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ")

/**
 * @param {string} address
 * @param {Record<string, string>} headers
 */
const rule = (address, headers) =>
  [address, ...Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`)].join("\n")

/** @param {string} out */
export function writeHeaders(out) {
  const pages = readPages(out)
  if (pages.length === 0) throw new Error(`${out} holds no pages. Run next build first.`)

  const rules = pages.map(({ address, html }) =>
    rule(address, {
      "Content-Security-Policy": `${policyFor(html)}; frame-ancestors 'none'`,
      ...sameForAll,
    }),
  )
  const files = rule("/_next/*", { "X-Content-Type-Options": "nosniff" })
  writeFileSync(join(out, "_headers"), [...rules, files].join("\n\n") + "\n")

  for (const { html } of pages.filter(({ file }) => file === unknownAddress)) {
    const meta = `<meta http-equiv="Content-Security-Policy" content="${policyFor(html)}"/>`
    writeFileSync(join(out, unknownAddress), html.replace("<head>", `<head>${meta}`))
  }
}

if (import.meta.main) writeHeaders(process.argv[2] ?? "out")
