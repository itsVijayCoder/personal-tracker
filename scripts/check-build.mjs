/** Checks the built app before it can be shipped. Prints every problem it finds. */
import { globSync, readFileSync } from "node:fs"
import { join, matchesGlob } from "node:path"
import { gzipSync } from "node:zlib"
import { readPages } from "./pages.mjs"

const limits = {
  firstLoadKB: 300,
  workerKB: 1000,
  // Cloudflare reads 2,000 characters of a line and 100 rules, and drops the rest without a word.
  headerLine: 1900,
  headerRules: 100,
}

/** @param {string | Buffer} content */
const compressedKB = (content) => gzipSync(content).length / 1000

/** @param {string} folder */
const filesIn = (folder) =>
  globSync("**/*", { cwd: folder, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))

/**
 * What a browser fetches before a page works: the page, its scripts and its styles. Scripts marked
 * noModule are for browsers that cannot run the app anyway.
 * @param {string} html
 */
function filesOfFirstLoad(html) {
  const tags = html.match(/<(script|link)\b[^>]*>/g) ?? []
  const needed = tags.filter(
    (tag) =>
      !/\snomodule/i.test(tag) && (tag.startsWith("<script") || /rel="stylesheet"/.test(tag)),
  )
  return new Set(needed.flatMap((tag) => /\s(?:src|href)="\/([^"?]+)/.exec(tag)?.[1] ?? []))
}

/** @param {string} out */
function tooLargePages(out) {
  return readPages(out).flatMap(({ address, html }) => {
    const files = [...filesOfFirstLoad(html)].map((file) => readFileSync(join(out, file)))
    const size = [html, ...files].reduce((sum, content) => sum + compressedKB(content), 0)
    return size > limits.firstLoadKB
      ? [`The first load of ${address} is ${size.toFixed(0)} KB, over ${limits.firstLoadKB}.`]
      : []
  })
}

/** @param {string} out */
function brokenHeaders(out) {
  const lines = readFileSync(join(out, "_headers"), "utf8").split("\n")
  const rules = lines.filter((line) => line.startsWith("/"))
  const problems = lines.flatMap((line, index) =>
    line.length > limits.headerLine
      ? [`_headers, line ${index + 1} has ${line.length} characters, over ${limits.headerLine}.`]
      : [],
  )
  if (rules.length > limits.headerRules) {
    problems.push(`_headers has ${rules.length} rules, over ${limits.headerRules}.`)
  }
  for (const { address } of readPages(out)) {
    const matching = rules.filter((rule) =>
      rule.endsWith("*") ? address.startsWith(rule.slice(0, -1)) : address === rule,
    ).length
    if (matching === 0) problems.push(`The page ${address} has no rule in _headers.`)
    if (matching > 1) problems.push(`The page ${address} matches ${matching} rules in _headers.`)
  }
  return problems
}

// In a script, "$1" stands for a part of a text and Rs1 may be a name, so more is asked of those.
const amountInCode = /[₹€]\s*\d|\bRs\.?\s+\d|["'`]Rs\.?\d|\$\d[\d,]*\.\d\d\b/
const amountInPage = /(?:[₹€$]|\bRs\.?)\s*\d/

/**
 * Looks at a page twice: with its tags, for the values of fields, and without, so that "₹" and
 * "570" in two elements are found together.
 * @param {string} html
 */
function pageHoldsAmount(html) {
  const markup = html.replaceAll(/<script\b.*?<\/script>/gs, "")
  return amountInPage.test(markup) || amountInPage.test(markup.replaceAll(/<[^>]*>/g, ""))
}

/** @type {{ about: string, found: (file: string, text: string) => boolean }[]} */
const refused = [
  {
    about: "is or names a source map",
    found: (file, text) => file.endsWith(".map") || text.includes("sourceMappingURL="),
  },
  {
    about: "names FIXED_NOW, the clock of the tests",
    found: (_, text) => text.includes("FIXED_NOW"),
  },
  { about: "belongs to the gallery", found: (file) => matchesGlob(file, "gallery{,.*,/**}") },
  {
    about: "holds an amount. Pages are public and hold no data",
    found: (file, text) =>
      amountInCode.test(text) || (file.endsWith(".html") && pageHoldsAmount(text)),
  },
]

/** @param {string} out */
const refusedContent = (out) =>
  filesIn(out).flatMap((path) => {
    const file = path.slice(out.length + 1)
    const text = readFileSync(path, "utf8")
    return refused.filter(({ found }) => found(file, text)).map(({ about }) => `${file} ${about}.`)
  })

/** @param {string} worker */
function tooLargeWorker(worker) {
  // Wrangler also puts a source map and a note into the folder. Neither is uploaded.
  const code = filesIn(worker).filter((file) => !/\.(map|md)$/.test(file))
  const size = compressedKB(Buffer.concat(code.map((file) => readFileSync(file))))
  return size > limits.workerKB
    ? [`The Worker is ${size.toFixed(0)} KB, over ${limits.workerKB}.`]
    : []
}

/**
 * @param {{ out: string, worker: string, config: string }} paths
 * @returns {string[]} one sentence for each problem
 */
export const problemsIn = ({ out, worker, config }) => [
  ...tooLargePages(out),
  ...brokenHeaders(out),
  ...refusedContent(out),
  ...tooLargeWorker(worker),
  ...(readFileSync(config, "utf8").includes("FIXED_NOW") ? [`${config} names FIXED_NOW.`] : []),
]

if (import.meta.main) {
  const problems = problemsIn({
    out: "out",
    worker: ".wrangler/bundle",
    config: "wrangler.jsonc",
  })
  for (const problem of problems) console.error(problem)
  if (problems.length > 0) process.exitCode = 1
  else console.log("The build is ready to ship.")
}
