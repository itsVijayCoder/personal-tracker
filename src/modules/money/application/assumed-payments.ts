import type { Lowered, StoredEntry } from "../domain"
import type { EntryStep } from "./after"

/** What is stored for assumed payments that are to be lower, or to go. */
export const stepsFor = (
  rows: readonly StoredEntry[],
  lowered: readonly Lowered[],
): readonly EntryStep[] =>
  lowered.flatMap(({ id, amount }) => {
    const before = rows.find((row) => row.id === id)
    return before ? [{ before, after: amount === 0 ? null : { ...before, amount } }] : []
  })
