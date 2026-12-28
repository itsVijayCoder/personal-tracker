import type { Committer } from "@/shared/commit"
import { addDays } from "@/shared/date"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import { longestQuiet, type PutOffInput, type StoredDecision } from "../domain"
import type { DecisionReader } from "./ports"

/** Makes a card quiet until a day to come. Which card it is does not matter here. */
export const makePutOff =
  ({
    decisions,
    commit,
  }: {
    decisions: DecisionReader
    commit: Committer<{ decisions: StoredDecision }>
  }): UseCase<PutOffInput, { changeId: string | null }> =>
  async ({ key, until }, context) => {
    const { today } = context
    if (until <= today || until > addDays(today, longestQuiet)) {
      throw new AppError("rule", "This is not a day to wait for.")
    }
    const before = await decisions.find(key)
    if (before?.quietUntil === until) return { changeId: null }
    const after = { id: key, version: 0, updatedAt: 0, ...before, quietUntil: until }
    return commit.commit(
      [
        before === null
          ? { op: "insert", table: "decisions", row: after }
          : { op: "update", table: "decisions", before, after },
      ],
      { label: "Put off", undo: true },
      context,
    )
  }
