import { type AnyRows, BrokenConstraint, type Change, type Committer } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { Context, UseCase } from "@/shared/use-case"
import { turnRound, undoProblem } from "../domain"
import type { ChangeReader } from "./ports"

/** Says in the words of undo why the commit was refused. */
function explain(error: unknown): unknown {
  if (error instanceof AppError && error.code === "conflict") {
    return new AppError("conflict", "This was changed again since, so it cannot be undone.")
  }
  if (error instanceof BrokenConstraint) {
    return new AppError(
      "conflict",
      "Something that was saved since depends on this, so it cannot be undone.",
    )
  }
  return error
}

/** Takes a whole commit back, whatever it was about, or touches nothing and says why. */
export const makeUndoChange =
  (ports: {
    changes: ChangeReader
    commit: Committer<AnyRows>
    /** The same changes with all that the rules of money make of them. */
    follow: (
      changes: readonly Change<AnyRows>[],
      context: Context,
    ) => Promise<readonly Change<AnyRows>[]>
  }): UseCase<{ changeId: string }, { changeId: null }> =>
  async ({ changeId }, context) => {
    const record = await ports.changes.find(changeId)
    const problem = undoProblem(record, context.now)
    if (problem === "done") throw new AppError("rule", "This was already undone.")
    if (record === null || problem === "late") throw new AppError("not_found", "Too late to undo.")

    const undone = { ...record, undone: true }
    try {
      await ports.commit.commit(
        [
          ...(await ports.follow(turnRound(record.list), context)),
          { op: "update", table: "changes", before: record, after: undone },
        ],
        { label: record.label, undo: false },
        context,
      )
    } catch (error) {
      throw explain(error)
    }
    return { changeId: null }
  }
