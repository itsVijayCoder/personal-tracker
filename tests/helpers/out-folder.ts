import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

/** A small made-up `out` folder. */
export function outWith(files: Record<string, string>): string {
  const out = mkdtempSync(join(tmpdir(), "out-"))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(out, name)), { recursive: true })
    writeFileSync(join(out, name), text)
  }
  return out
}
