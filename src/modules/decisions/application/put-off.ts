import type { Change, Committer } from "@/shared/commit"
import { addDays } from "@/shared/date"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import { longestQuiet, type PutOffInput, type StoredDecision } from "../domain"
import type { DecisionReader } from "./ports"

/** Makes cards quiet until a day to come. Which cards they are does not matter here. */
export const makePutOff =
  ({
    decisions,
    commit,
  }: {
    decisions: DecisionReader
    commit: Committer<{ decisions: StoredDecision }>
  }): UseCase<PutOffInput, { changeId: string | null }> =>
  async ({ cards }, context) => {
    const { today } = context
    if (cards.some(({ until }) => until <= today || until > addDays(today, longestQuiet))) {
      throw new AppError("rule", "This is not a day to wait for.")
    }
    const known = await decisions.find(cards.map(({ key }) => key))
    const changes = cards.flatMap(
      ({ key, until, amount }): Change<{ decisions: StoredDecision }>[] => {
        const before = known.find(({ id }) => id === key)
        const said = { quietUntil: until, amount }
        if (before === undefined) {
          const row = { id: key, version: 0, updatedAt: 0, ...said }
          return [{ op: "insert", table: "decisions", row }]
        }
        if (before.quietUntil === until && before.amount === amount) return []
        return [{ op: "update", table: "decisions", before, after: { ...before, ...said } }]
      },
    )
    if (changes.length === 0) return { changeId: null }
    return commit.commit(changes, { label: "Put off", undo: true }, context)
  }
