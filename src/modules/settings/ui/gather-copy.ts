import { ApiError, call } from "@/client/api"
import { type Copy, type CopyPage, type OwnRows, type OwnTable, settingsContracts } from "../domain"

/** How often a copy may start again because something was changed meanwhile. */
const startsAgain = 3

const isConflict = (error: unknown) => error instanceof ApiError && error.code === "conflict"

/** All pages of these tables, one after another, each of the state that the first one named. */
async function gatherOnce<T extends OwnTable>(
  tables: readonly T[],
  signal: AbortSignal,
): Promise<Copy<T>> {
  const copy: Partial<{ [K in T]: OwnRows[K][] }> = {}
  let revision: number | undefined
  for (const table of tables) {
    const rows: OwnRows[T][] = []
    let after: string | null | undefined
    while (after !== null) {
      const asked = { table, after, revision }
      // The contract does not know which table was asked for.
      const page = (await call(settingsContracts.exportPage, asked, { signal })) as CopyPage<T>
      signal.throwIfAborted()
      revision = page.revision
      rows.push(...page.rows)
      after = page.next
    }
    copy[table] = rows
  }
  return copy as Copy<T>
}

/** Reads a whole copy, and never one that is made of two states. */
export async function gatherCopy<T extends OwnTable>(
  tables: readonly T[],
  signal: AbortSignal,
): Promise<Copy<T>> {
  for (let started = 0; ; started++) {
    try {
      return await gatherOnce(tables, signal)
    } catch (error) {
      if (!isConflict(error)) throw error
      if (started === startsAgain)
        throw new ApiError(
          "conflict",
          "Something is still changing your data. Try again in a minute.",
        )
    }
  }
}
