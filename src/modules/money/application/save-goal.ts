import { BrokenConstraint, type Change, type Stored } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { Paise } from "@/shared/money"
import type { UseCase } from "@/shared/use-case"
import {
  answers,
  type CorrectGoalsInput,
  type FromGoal,
  type GoalInput,
  goalProblems,
  heldIn,
  moreThanFree,
  setAsideFor,
  type StoredGoal,
} from "../domain"
import { upToDate } from "./cards"
import { askGoalsOf } from "./goals"
import { goalFacts, toLists } from "./listed"
import type { MoneyPorts, MoneyRows } from "./ports"
import { gone, lastOf, named, newRow, refuseProblems, rowToSave, seen } from "./rows"

type Seen = Pick<Stored, "id" | "version">

/** Adds a goal, or changes what it is for. What it holds is changed by `makeCorrectGoals`. */
export const makeSaveGoal =
  ({ money, commit }: MoneyPorts): UseCase<GoalInput, { changeId: string | null }> =>
  async (input, context) => {
    const stored = await money.lists(context.today)
    const { before, isRepeated } = rowToSave(stored.goals, input)
    if (isRepeated) return { changeId: null }
    const lists = toLists(stored, context.today)
    const problems = goalProblems(input, lists)
    if (problems.opening !== undefined) {
      throw new AppError("rule", problems.opening, {
        ...problems,
        free: String(lists.setAside.free),
      })
    }
    refuseProblems(problems)

    const { id, name, target, monthly, opening = 0 } = input
    const start = {
      ...newRow(id),
      position: lastOf(stored.goals),
      opening,
      status: "active" as const,
    }
    const row: StoredGoal = { ...(before ?? start), ...named(name), target, monthly }
    return commit.commit(
      [
        before === null
          ? { op: "insert", table: "goals", row }
          : { op: "update", table: "goals", before, after: row },
      ],
      { label: name, undo: true },
      context,
    )
  }

/**
 * Ends a goal, so that what it holds is free, or deletes one that nothing points to. It says how
 * much that is by now: less than it held if the goals held more than there is.
 */
export const makeEndGoal =
  ({
    money,
    commit,
  }: MoneyPorts): UseCase<Seen, { changeId: string | null; deleted: boolean; freed: Paise }> =>
  async (given, context) => {
    const stored = await money.lists(context.today)
    const before = seen(stored.goals, given)
    const deleted = !stored.usedGoalIds.includes(before.id)
    if (before.status === "ended" && !deleted) return { changeId: null, deleted, freed: 0 }
    const change: Change<MoneyRows> = deleted
      ? { op: "delete", table: "goals", before }
      : { op: "update", table: "goals", before, after: { ...before, status: "ended" } }
    const facts = goalFacts(upToDate(stored, context.today), context.today)
    const freed = Math.max(0, heldIn(before, facts).holds - setAsideFor(facts).over)
    const about = { label: before.name, undo: true }
    return { ...(await commit.commit([change], about, context)), deleted, freed }
  }

/** Opens an ended goal again. It holds what it did, if that is still there. */
export const makeReopenGoal =
  ({
    money,
    commit,
  }: MoneyPorts): UseCase<
    Seen & { fromGoals?: readonly FromGoal[] | undefined },
    { changeId: string | null; emptied: readonly string[] }
  > =>
  async ({ fromGoals: from, ...given }, context) => {
    const { today } = context
    const stored = await money.lists(today)
    const before = seen(stored.goals, given)
    if (before.status === "active") return { changeId: null, emptied: [] }
    const isTaken = stored.goals.some(
      ({ status, nameKey }) => status === "active" && nameKey === before.nameKey,
    )
    if (isTaken) {
      throw new AppError("rule", "You already have a goal with that name. Rename that one first.")
    }
    const after: StoredGoal = { ...before, status: "active" }
    const change = { op: "update", table: "goals", before, after } as const
    const kept = askGoalsOf(stored, [change], { today, from })
    const about = { label: before.name, undo: true }
    const { changeId } = await commit.commit([change, ...kept.changes], about, context)
    return { changeId, emptied: kept.emptied }
  }

const changedSince = () =>
  new AppError("conflict", "What this goal holds has changed. Look at it again.")

/**
 * Says what goals hold: more of what is free, less, or another part of the same. One that is short
 * can start again from nothing. Nobody is asked, as this is the answer. More than there is cannot be
 * given. `over` is what is still missing then.
 */
export const makeCorrectGoals =
  ({
    money,
    commit,
  }: MoneyPorts): UseCase<CorrectGoalsInput, { changeId: string | null; over: Paise }> =>
  async ({ over: missing, goals: asked }, context) => {
    const { today } = context
    const stored = await money.lists(today)
    const facts = goalFacts(upToDate(stored, today), today)
    const all = asked.map(({ id: ownId, goalId, was, now }) => {
      const goal = stored.goals.find(({ id }) => id === goalId)
      if (goal === undefined) throw gone()
      if (goal.status === "ended") throw new AppError("rule", `${goal.name} has ended.`)
      const { holds, short } = heldIn(goal, facts)
      return { goal, ownId, was, now, holds, sum: holds - short }
    })
    const { free, over } = setAsideFor(facts)
    // The same request again, or it came to the same on another device.
    if (all.every(({ sum, now }) => sum === now)) return { changeId: null, over }
    if (all.some(({ sum, was }) => sum !== was)) throw changedSince()
    if (missing !== undefined) {
      if (missing !== over) {
        throw new AppError("conflict", "What your goals hold has changed. Look at it again.")
      }
      const from = all.map(({ goal: { id }, holds, now }) => ({ goalId: id, amount: holds - now }))
      const goals = all.map(({ goal: { id, name }, holds }) => ({ id, name, holds }))
      if (!answers({ over, goals }, from)) {
        throw new AppError("rule", "Say where all of it came from, and no more than that.")
      }
    }
    const more = all.reduce((sum, { holds, now }) => sum + now - holds, 0)
    if (more > free) {
      throw new AppError("rule", moreThanFree, { free: String(free) })
    }
    const changes = all
      .filter(({ sum, now }) => sum !== now)
      .map(({ goal, ownId, sum, now }): Change<MoneyRows> => {
        // It covers what the goal was short of, so that it holds what somebody says from here on.
        const about = { goalId: goal.id, amount: now - sum, date: today }
        const row = { ...newRow(), id: ownId, ...about, balanceCheckId: null, keeps: false }
        return { op: "insert", table: "goalCorrections", row }
      })
    const [only, ...others] = all
    const label = only === undefined || others.length > 0 ? "Goals" : only.goal.name
    const { changeId } = await commit
      .commit(changes, { label, undo: true }, context)
      .catch((error: unknown) => {
        // It was stored before, and what came since brought the goal back to what was seen then.
        throw error instanceof BrokenConstraint ? changedSince() : error
      })
    return { changeId, over: over === 0 ? 0 : Math.max(0, over + more) }
  }
