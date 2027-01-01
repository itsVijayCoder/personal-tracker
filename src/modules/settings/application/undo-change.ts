import type { AnyRows, Committer } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import { turnRound, undoProblem } from "../domain"
import type { ChangeReader } from "./ports"

/**
 * Puts back exactly what was there before a commit, whatever it was about. Nothing is worked out
 * again: it was right then, and nothing else was stored since. What time has brought is the job's.
 */
export const makeUndoChange =
  (ports: {
    changes: ChangeReader
    commit: Committer<AnyRows>
  }): UseCase<{ changeId: string }, { changeId: null }> =>
  async ({ changeId }, context) => {
    const record = await ports.changes.find(changeId)
    const problem = undoProblem(record, context)
    if (problem === "done") throw new AppError("rule", "This was already undone.")
    if (record === null || problem === "late") throw new AppError("not_found", "Too late to undo.")
    if (problem === "changed") {
      throw new AppError("conflict", "Something else was changed since, so this cannot be undone.")
    }
    const after = { ...record, undone: true }
    await ports.commit.commit(
      [...turnRound(record.list), { op: "update", table: "changes", before: record, after }],
      { label: record.label, undo: false, isUndo: true },
      context,
    )
    return { changeId: null }
  }
