/**
 * Import resolver for eslint-plugin-boundaries.
 *
 * Works from the path alone and does not need the file to exist. With an ordinary resolver, an
 * import that cannot be found counts as a package, and the layer rules would let it pass.
 * TypeScript reports files that are really missing.
 */
import { existsSync, statSync } from "node:fs"
import { dirname, extname, resolve as resolvePath } from "node:path"

const root = resolvePath(import.meta.dirname, "..")
const extensions = [".ts", ".tsx", ".mjs", ".css"]

/** @param {string} path */
const isFile = (path) => existsSync(path) && statSync(path).isFile()

export const interfaceVersion = 2

/**
 * @param {string} source
 * @param {string} importer
 * @returns {{ found: boolean, path?: string }}
 */
export function resolve(source, importer) {
  const target = source.startsWith("@/")
    ? resolvePath(root, "src", source.slice(2))
    : source.startsWith(".")
      ? resolvePath(dirname(importer), source)
      : null
  if (target === null) return { found: false }

  if (extname(target) !== "" && isFile(target)) return { found: true, path: target }
  const file = extensions.map((extension) => target + extension).find(isFile)
  return { found: true, path: file ?? resolvePath(target, "index.ts") }
}
