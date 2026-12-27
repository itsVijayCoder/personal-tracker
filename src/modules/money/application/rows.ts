import type { Stored } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import { newId } from "@/shared/id"
import { type Entry, nameKey, type SeenEntry, type StoredEntry } from "../domain"

/** What every new row starts with. */
export const newRow = (id = newId()): Stored => ({ id, version: 0, updatedAt: 0 })

/** A new entry that nobody typed. */
export const newEntry = (
  about: Omit<
    StoredEntry,
    keyof Stored | "beforeCheck" | "toBeforeCheck" | "nextBill" | "notForBill" | "clientId"
  >,
): StoredEntry => ({
  ...newRow(),
  ...about,
  ...{
    beforeCheck: false,
    toBeforeCheck: false,
    nextBill: false,
    notForBill: false,
    clientId: null,
  },
})

/** An entry as the rules of money know it. */
export const entryOf = (row: StoredEntry): Entry => ({ ...row, goalId: null })

/** An entry as a screen gets it, in the version that it changes. */
export function seenEntryOf(row: StoredEntry): SeenEntry {
  const { id, version, kind, accountId, toAccountId, amount, date, enteredAt, note } = row
  const { categoryId, itemId, assumed, beforeCheck, toBeforeCheck, nextBill, notForBill } = row
  return {
    ...{ id, version, kind, accountId, toAccountId, amount, date, enteredAt, note },
    ...{ categoryId, goalId: null, itemId, assumed, beforeCheck, toBeforeCheck, nextBill },
    notForBill,
  }
}

export const named = (name: string) => ({ name, nameKey: nameKey(name) })

/** The place behind all others. */
export const lastOf = (rows: readonly { position: number }[]): number =>
  Math.max(-1, ...rows.map(({ position }) => position)) + 1

export const gone = () =>
  new AppError("conflict", "This was deleted somewhere else in the meantime.")

/** The row that somebody has seen, in the version that they saw. `commit` refuses an older one. */
export function seen<Row extends Stored>(
  rows: readonly Row[],
  { id, version }: Pick<Stored, "id" | "version">,
): Row {
  const row = rows.find((one) => one.id === id)
  if (row === undefined) throw gone()
  return { ...row, version }
}

/**
 * The row that a form changes, or null for a new one. A new one that is there already came with the
 * same request before, and only the answer to it was lost.
 */
export function rowToSave<Row extends Stored>(
  rows: readonly Row[],
  form: Pick<Stored, "id" | "version">,
): { before: Row | null; isRepeated: boolean } {
  if (form.version > 0) return { before: seen(rows, form), isRepeated: false }
  return { before: null, isRepeated: rows.some(({ id }) => id === form.id) }
}

/** Refuses what a form should have refused already, with the first problem as the sentence. */
export function refuseProblems(problems: Readonly<Partial<Record<string, string>>>): void {
  const found = Object.entries(problems).flatMap(([field, message]) =>
    message === undefined ? [] : [[field, message] as const],
  )
  const [first] = found
  if (first !== undefined) throw new AppError("rule", first[1], Object.fromEntries(found))
}
