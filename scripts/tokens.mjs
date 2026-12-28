/** Reads the raw values out of tokens.css, for what cannot use a CSS variable, and for the tests. */
import { readFileSync } from "node:fs"

/** @typedef {{ theme: "day" | "night", sky?: string, buttons?: string }} Look */

const file = new URL("../src/app/tokens.css", import.meta.url)
const pair = /light-dark\(((?:[^(),]|\([^()]*\))+),((?:[^(),]|\([^()]*\))+)\)/g

/** @param {string} css */
const withoutComments = (css) => css.replaceAll(/\/\*.*?\*\//gs, "")

/**
 * The rules that are always on, without those inside `@media`.
 * @param {string} css
 */
function blocks(css) {
  const outside = withoutComments(css).replaceAll(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, "")
  return [...outside.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector = "", body = ""]) => ({
    selectors: selector.split(",").map((one) => one.trim()),
    values: Object.fromEntries(
      [...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name = "", value = ""]) => [
        name,
        value.trim(),
      ]),
    ),
  }))
}

const rules = blocks(readFileSync(file, "utf8"))

/**
 * The value of a token in one look, such as `#0e1b2a`.
 * @param {string} name
 * @param {Look} look
 * @returns {string}
 */
export function token(name, look) {
  const active = [":root", `[data-sky="${look.sky}"]`, `[data-buttons="${look.buttons}"]`]
  const value = rules
    .filter(({ selectors }) => selectors.some((one) => active.includes(one)))
    .map(({ values }) => values[name])
    .findLast((found) => found !== undefined)
  if (value === undefined) throw new Error(`tokens.css has no --${name}.`)
  const other = /^var\(--([\w-]+)\)$/.exec(value)?.[1]
  if (other !== undefined) return token(other, look)
  return value.replaceAll(pair, look.theme === "day" ? "$1" : "$2").trim()
}
