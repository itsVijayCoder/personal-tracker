import type { Change } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { Paise } from "@/shared/money"
import type { Context } from "@/shared/use-case"
import {
  asideChange,
  type FromGoal,
  type GoalsQuestion,
  keepGoals,
  questionAsked,
  type StoredEntry,
  touchesAside,
} from "../domain"
import { checkSteps, entrySteps, goalAmounts, storedAfter } from "./after"
import { upToDate } from "./cards"
import { asideIn, goalFacts } from "./listed"
import type { MoneyRows, StoredLists } from "./ports"
import { newRow } from "./rows"

type Changes = readonly Change<MoneyRows>[]

/** An entry that has nothing to do with what is set aside is of no goal. */
export const withItsGoal = <Row extends Pick<StoredEntry, "goalId" | "accountId" | "toAccountId">>(
  stored: StoredLists,
  entry: Row,
): Row =>
  entry.goalId === null || touchesAside(entry, asideIn(stored)) ? entry : { ...entry, goalId: null }

/** What an entry does to its goal. Nothing when it is of none, or only moves inside of the savings. */
export const putIntoGoal = (stored: StoredLists, entry: StoredEntry | undefined): Paise =>
  entry === undefined || entry.goalId === null ? 0 : asideChange(entry, { aside: asideIn(stored) })

export interface Kept {
  /** Stored as part of the change, so that Undo takes back both. */
  changes: Changes
  /** The goals that hold nothing now, as more was taken out of them than they held. */
  emptied: readonly string[]
  asks: GoalsQuestion | null
}

/**
 * What some changes make of the goals. Every use case that can move what is set aside or what goals
 * hold asks here, and nowhere else. `after` has the changes and everything that follows from them.
 */
export function goalsKept(
  stored: StoredLists,
  { changes, after }: { changes: Changes; after: StoredLists },
  {
    today,
    from,
    isUndo = false,
  }: Pick<Context, "today"> & { from?: readonly FromGoal[] | undefined; isUndo?: boolean },
): Kept {
  if (after.goals.length === 0) return { changes: [], emptied: [], asks: null }
  const { steps, emptied, asks } = keepGoals(
    goalFacts(upToDate(stored, today), today),
    goalFacts(after, today),
    { corrections: goalAmounts(changes), entries: entrySteps(changes), today, isUndo, from },
  )
  const balanceCheckId = checkSteps(changes).find(({ after }) => after !== null)?.after?.id ?? null
  return {
    changes: steps.map((step) => ({
      ...{ op: "insert", table: "goalCorrections" },
      row: { ...newRow(), ...step, balanceCheckId },
    })),
    ...{ emptied, asks },
  }
}

/** The same, and refuses the change while somebody has to say which goal it came from. */
export function askGoals(...given: Parameters<typeof goalsKept>): Omit<Kept, "asks"> {
  const { asks, ...kept } = goalsKept(...given)
  if (asks === null) return kept
  throw new AppError(
    "goals",
    "Your goals would hold more than you have set aside. Say which one it came from.",
    questionAsked(asks),
  )
}

/** For what is stored by itself, with nothing else that follows from it. */
export const askGoalsOf = (
  stored: StoredLists,
  changes: Changes,
  about: Parameters<typeof goalsKept>[2],
): Omit<Kept, "asks"> => {
  const after = upToDate(storedAfter(stored, changes, about.today), about.today)
  return askGoals(stored, { changes, after }, about)
}
