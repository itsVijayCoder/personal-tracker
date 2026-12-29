import type { AnyRows, Change, ChangeRecord } from "@/shared/commit"

const oneDay = 86_400_000

/** The changes that take a commit back. The last one goes first, as others may depend on it. */
export const turnRound = (list: readonly Change<AnyRows>[]): Change<AnyRows>[] =>
  list.toReversed().map((change) => {
    const { op, table } = change
    switch (op) {
      case "insert":
        return { op: "delete", table, before: change.row }
      case "update":
        return { op, table, before: change.after, after: change.before }
      case "delete":
        return { op: "insert", table, row: change.before }
      case "repoint":
        return { ...change, from: change.to, to: change.from }
    }
  })

export interface Undone {
  changeId: null
  /** The goals that hold nothing now, by name, as more was taken out of them than they held. */
  emptied: readonly string[]
}

/** What was saved by then cannot be undone any more. */
export const undoEndsBy = (now: number): number => now - oneDay

/** Why something cannot be undone. A record is removed after a day, at the latest by the next job. */
export function undoProblem(record: ChangeRecord | null, now: number): "late" | "done" | null {
  if (record === null) return "late"
  // Undoing sets the time of the record again, so this comes first.
  if (record.undone) return "done"
  return record.updatedAt <= undoEndsBy(now) ? "late" : null
}
