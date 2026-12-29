import { type AnyRows, BrokenConstraint, type Change, type Committer } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { Context, UseCase } from "@/shared/use-case"
import type { FromGoal } from "@/modules/money/domain"
import { turnRound, type Undone, undoProblem } from "../domain"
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
      /** The goals that it came from, once somebody was asked. */
      from: readonly FromGoal[] | undefined,
    ) => Promise<{ changes: readonly Change<AnyRows>[]; emptied: Undone["emptied"] }>
  }): UseCase<{ changeId: string; fromGoals?: readonly FromGoal[] | undefined }, Undone> =>
  async ({ changeId, fromGoals }, context) => {
    const record = await ports.changes.find(changeId)
    const problem = undoProblem(record, context.now)
    if (problem === "done") throw new AppError("rule", "This was already undone.")
    if (record === null || problem === "late") throw new AppError("not_found", "Too late to undo.")

    const undone = { ...record, undone: true }
    try {
      const { changes, emptied } = await ports.follow(turnRound(record.list), context, fromGoals)
      await ports.commit.commit(
        [...changes, { op: "update", table: "changes", before: record, after: undone }],
        { label: record.label, undo: false },
        context,
      )
      return { changeId: null, emptied }
    } catch (error) {
      throw explain(error)
    }
  }
