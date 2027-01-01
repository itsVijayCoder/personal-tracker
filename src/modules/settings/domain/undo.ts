import type { AnyRows, Change, ChangeRecord } from "@/shared/commit"
import type { Context } from "@/shared/use-case"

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

/** What was saved by then cannot be undone any more. */
export const undoEndsBy = (now: number): number => now - oneDay

/**
 * Why something cannot be undone. Only the last commit of all can be, so that what comes back fits
 * everything that is there. A record is removed after a day, at the latest by the next job.
 */
export function undoProblem(
  record: ChangeRecord | null,
  { now, revision }: Pick<Context, "now" | "revision">,
): "late" | "done" | "changed" | null {
  if (record === null) return "late"
  if (record.undone) return "done"
  if (record.revision === null || record.updatedAt <= undoEndsBy(now)) return "late"
  return record.revision === revision ? null : "changed"
}
