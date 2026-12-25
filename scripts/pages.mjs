import { globSync, readFileSync } from "node:fs"
import { join } from "node:path"

/** The page for every address that does not exist. */
export const unknownAddress = "404.html"

/**
 * The address Cloudflare serves a page at: money.html at /money, money/index.html at /money/.
 * @param {string} file
 */
const addressOf = (file) => `/${file.replace(/(?<=^|\/)index\.html$|\.html$/, "")}`

/**
 * Every built page.
 * @param {string} out
 */
export const readPages = (out) =>
  globSync("**/*.html", { cwd: out })
    .sort()
    .map((file) => ({
      file,
      address: addressOf(file),
      html: readFileSync(join(out, file), "utf8"),
    }))
