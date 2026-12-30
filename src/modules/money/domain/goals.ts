import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { type BehaviourId, behaviourOf } from "./behaviours"
import { effect } from "./effect"
import type { Entry } from "./entry"

/** Something that is saved for. */
export interface Goal {
  id: string
  name: string
  target: Paise
  /** What somebody means to put by each month. Only a suggestion: it changes no figure. */
  monthly: Paise | null
  /** What of the savings was for it when it was added. */
  opening: Paise
  /** An ended one holds nothing. What was in it is free again. */
  status: "active" | "ended"
}

/** Entries of one goal that are of one kind and between the same accounts, added up. */
export interface GoalSum extends Pick<Entry, "kind" | "accountId" | "toAccountId" | "amount"> {
  goalId: string
}
interface OfGoal {
  goalId: string
  /** Signed. */
  amount: Paise
}

/**
 * How much more an entry took out of its goal than it held. The goal was brought to nothing with a
 * correction. Once the entry is gone, that is not to be found in the goal as if it had been there.
 */
export interface ShortOfGoal extends OfGoal {
  transactionId: string
  /** When it was stored last, and the day that it is about. */
  at: number
  date: DateKey
}

/** What all goals rest on, at one moment. */
export interface GoalFacts {
  goals: readonly Goal[]
  sums: readonly GoalSum[]
  /** The corrections of each goal. */
  corrected: readonly OfGoal[]
  /** Those of them that name an entry. */
  short: readonly ShortOfGoal[]
  /** Your own accounts that are set aside. */
  aside: readonly { id: string; balance: Paise }[]
}

/** Whether what is moved to an account counts as saved. Goals are made of what is in these. */
export const isSetAside = (behaviour: BehaviourId | null): boolean =>
  behaviour !== null && behaviourOf(behaviour).monthFlow === "saved"

/** What entries took too much, with some corrections added. */
export function shortWith(
  short: readonly ShortOfGoal[],
  corrections: readonly (Omit<ShortOfGoal, "transactionId" | "at"> & {
    transactionId: string | null
    updatedAt: number
  })[],
): ShortOfGoal[] {
  const all = new Map<string, ShortOfGoal>()
  const add = ({ goalId, transactionId, amount, date, at }: ShortOfGoal) => {
    const key = `${goalId} ${transactionId}`
    const known = all.get(key) ?? { amount: 0, date, at }
    all.set(key, {
      ...{ goalId, transactionId, amount: known.amount + amount },
      ...{ date: date > known.date ? date : known.date, at: Math.max(at, known.at) },
    })
  }
  short.forEach(add)
  for (const { goalId, transactionId, amount, date, updatedAt: at } of corrections) {
    if (transactionId !== null) add({ goalId, transactionId, amount, date, at })
  }
  return [...all.values()].filter(({ amount }) => amount !== 0)
}

type Accounts = Pick<GoalFacts, "aside">
type Money = Pick<Entry, "kind" | "accountId" | "toAccountId" | "amount">

/** Whether an entry has to do with what is set aside, and so can be of a goal. */
export const touchesAside = (
  { accountId, toAccountId }: Pick<Entry, "accountId" | "toAccountId">,
  aside: readonly { id: string }[],
): boolean => aside.some(({ id }) => id === accountId || id === toAccountId)

/** Whether it puts something by or takes something out, so that somebody can say for which goal. */
export function mayHaveGoal(
  { accountId, toAccountId }: { accountId: string | null; toAccountId: string | null },
  accounts: readonly { id: string; behaviour: BehaviourId | null }[],
): boolean {
  const isAside = (id: string | null) =>
    accounts.some((one) => one.id === id && isSetAside(one.behaviour))
  return accountId !== null && isAside(accountId) !== isAside(toAccountId)
}

/** What an entry does to everything that is set aside. Nothing when it only moves inside of it. */
export const asideChange = (entry: Money, { aside }: { aside: readonly { id: string }[] }): Paise =>
  effect(entry).reduce(
    (sum, { accountId, amount }) => (aside.some(({ id }) => id === accountId) ? sum + amount : sum),
    0,
  )

const sumFor = (goalId: string, all: readonly OfGoal[]): Paise =>
  all.reduce((sum, one) => (one.goalId === goalId ? sum + one.amount : sum), 0)

const entriesOf = (goalId: string, sums: readonly GoalSum[], accounts: Accounts): Paise =>
  sums.reduce((all, sum) => (sum.goalId === goalId ? all + asideChange(sum, accounts) : all), 0)

/** All that was put into a goal less what was taken out. It is kept for an ended one as well. */
const putInto = ({ id, opening }: Goal, { sums, corrected, ...accounts }: GoalFacts): Paise =>
  opening + entriesOf(id, sums, accounts) + sumFor(id, corrected)

/** What a goal holds: its opening, its entries and its corrections. Never less than nothing. */
export const goalHolds = (goal: Goal, facts: GoalFacts): Paise =>
  goal.status === "ended" ? 0 : Math.max(0, putInto(goal, facts))

export interface SetAside {
  /** All that is set aside. */
  total: Paise
  /** What is in no goal. */
  free: Paise
  /** What the goals hold and is not there. Nothing, unless time did what nobody could be asked about. */
  over: Paise
}

/** What the accounts have for goals, of which some is in them. */
export function setAside(held: Paise, { aside }: Accounts): SetAside {
  const total = Math.max(
    0,
    aside.reduce((sum, { balance }) => sum + balance, 0),
  )
  return { total, free: Math.max(0, total - held), over: Math.max(0, held - total) }
}

export const setAsideFor = (facts: GoalFacts): SetAside =>
  setAside(
    facts.goals.reduce((sum, goal) => sum + goalHolds(goal, facts), 0),
    facts,
  )

/** What is taken from one goal, as the answer to "Which goal did it come from?" */
export interface FromGoal {
  goalId: string
  amount: Paise
}
export interface GoalsQuestion {
  /** How much has to come out of the goals. */
  over: Paise
  /** The goals that hold something once the change is made. */
  goals: readonly { id: string; name: string; holds: Paise }[]
}

/** Whether somebody said where all of it comes from, and no goal gives more than it holds. */
export function answers({ over, goals }: GoalsQuestion, from: readonly FromGoal[]): boolean {
  const isOnce = new Set(from.map(({ goalId }) => goalId)).size === from.length
  const isThere = from.every(({ goalId, amount }) =>
    goals.some(({ id, holds }) => id === goalId && amount > 0 && amount <= holds),
  )
  return isOnce && isThere && from.reduce((sum, { amount }) => sum + amount, 0) === over
}

interface GoalStep extends OfGoal {
  /** Made because an account became something else, so that the goal holds what it held. */
  keeps: boolean
  /** The entry that took more than there was. */
  transactionId: string | null
  date: DateKey
}
export interface GoalsKept {
  /** What has to be stored with the change. */
  steps: readonly GoalStep[]
  /** The goals that more was taken out of than they held, by name. They hold nothing now. */
  emptied: readonly string[]
  /** Asked before anything is stored. Null when there is nothing to ask. */
  asks: GoalsQuestion | null
}

/** What a change is made of, as far as goals go. */
export interface GoalsChange {
  /** The entries of it, in the order in which they are stored. */
  entries: readonly { before: Entry | null; after: Entry | null }[]
  /** The corrections of it, below zero for what is taken back. */
  corrections: readonly (OfGoal & { keeps: boolean; transactionId: string | null })[]
  today: DateKey
  /** All of it comes back at once, and was there together before. */
  isUndo: boolean
  /** The answer to "Which goal did it come from?" */
  from: readonly FromGoal[] | undefined
}

/** What one entry of a change does to one goal. */
interface GoalMove {
  transactionId: string
  amount: Paise
  /** The entry as it was, when the goal has less taken out of it, or more put in, than it had. */
  gives: Entry | null
  /** Taken by time, and not by somebody. */
  assumed: boolean
  date: DateKey
}

function movesOf(
  goalId: string,
  { entries, corrections, today }: GoalsChange,
  accounts: Accounts,
): GoalMove[] {
  const does = (entry: Entry | null) =>
    entry?.goalId !== goalId || entry.date > today ? 0 : asideChange(entry, accounts)
  return entries.flatMap(({ before, after }) => {
    const entry = after ?? before
    if (entry === null) return []
    const { id: transactionId, assumed, date } = entry
    // What Undo takes back of the entry's own corrections is not given a second time.
    const own = corrections.filter((one) => one.transactionId === transactionId)
    const amount = does(after) - does(before) + sumFor(goalId, own)
    const gives = does(before) !== 0 && amount > 0 ? before : null
    return amount === 0 ? [] : [{ transactionId, amount, gives, assumed, date }]
  })
}

/**
 * What entries take back of what was too much for a goal, as they are gone or smaller: each its own
 * first, and then what came after it, which it would have left the money for.
 */
function takenBack(moves: readonly GoalMove[], short: readonly ShortOfGoal[]): ShortOfGoal[] {
  const left = new Map(short.map((one) => [one, one.amount]))
  for (const { gives, amount, transactionId } of moves) {
    if (gives === null) continue
    const { enteredAt, date } = gives
    const isOwn = (one: ShortOfGoal) => one.transactionId === transactionId
    const isLater = ({ at, date: day }: ShortOfGoal) =>
      at > enteredAt || (at === enteredAt && day >= date)
    let rest = amount
    for (const one of [...short.filter(isOwn), ...short.filter((one) => !isOwn(one))]) {
      if (!isOwn(one) && !isLater(one)) continue
      const is = left.get(one) ?? 0
      const back = Math.max(0, Math.min(is, rest))
      left.set(one, is - back)
      rest -= back
    }
  }
  return short.flatMap((one) => {
    const back = one.amount - (left.get(one) ?? 0)
    return back === 0 ? [] : [{ ...one, amount: 0 - back }]
  })
}

/**
 * Goes through what a change takes out of a goal and puts into it, first what time did and day by
 * day. So it comes to the same, had each day been stored for itself. It gives what the goal holds
 * then, and by how much each entry took more than was there.
 */
function follow(
  sum: Paise,
  moves: readonly GoalMove[],
  { today, isUndo }: Pick<GoalsChange, "today" | "isUndo">,
) {
  const inOrder = moves
    .filter(({ gives }) => gives === null)
    .toSorted((a, b) => {
      if (isUndo) return b.amount - a.amount
      if (a.assumed !== b.assumed) return a.assumed ? -1 : 1
      return a.date === b.date ? b.amount - a.amount : a.date < b.date ? -1 : 1
    })
  const missing: Omit<GoalStep, "goalId" | "keeps">[] = []
  const start = { transactionId: null, amount: sum, assumed: false, date: today }
  let holds = 0
  for (const { transactionId, amount, assumed, date } of [
    { ...start, amount: inOrder.reduce((rest, one) => rest - one.amount, sum) },
    ...inOrder,
  ]) {
    holds += amount
    if (holds >= 0) continue
    missing.push({ transactionId, amount: 0 - holds, date: assumed ? date : today })
    holds = 0
  }
  return { holds, missing }
}

/**
 * What a change makes of the goals, so that they never hold what is not there. It is given
 * everything as it was and as it will be, with all that follows from the change.
 *
 * An account that is set aside from now on, or no longer, gives its past entries another meaning.
 * Each goal still holds what it held, so only what these entries mean differently is corrected.
 */
export function keepGoals(before: GoalFacts, after: GoalFacts, change: GoalsChange): GoalsKept {
  const { today, from } = change
  const kept = change.corrections.filter(({ keeps }) => keeps)
  const all = after.goals.map((goal) => {
    const { id, name } = goal
    const meant = entriesOf(id, before.sums, before) - entriesOf(id, before.sums, after)
    const keeps = meant - sumFor(id, kept)
    const moves = movesOf(id, change, after)
    const back = takenBack(
      moves,
      after.short.filter(({ goalId }) => goalId === id),
    )
    const sum = putInto(goal, after) + keeps + sumFor(id, back)
    const isEnded = goal.status === "ended"
    return { id, name, keeps, back, ...follow(isEnded ? 0 : sum, isEnded ? [] : moves, change) }
  })
  const { over } = setAside(
    all.reduce((sum, { holds }) => sum + holds, 0),
    after,
  )
  // What was too much already is asked about where the goals are, and holds up nothing else.
  const question =
    over > setAsideFor(before).over
      ? {
          over,
          goals: all.flatMap(({ id, name, holds }) => (holds > 0 ? [{ id, name, holds }] : [])),
        }
      : null
  const isAnswered = question !== null && from !== undefined && answers(question, from)
  const steps = all.flatMap(({ id: goalId, keeps, back, missing }): GoalStep[] => {
    const taken = isAnswered ? (from.find((one) => one.goalId === goalId)?.amount ?? 0) : 0
    const about = { goalId, transactionId: null, date: today }
    return [
      { ...about, amount: keeps, keeps: true },
      { ...about, amount: 0 - taken, keeps: false },
      ...back.map(({ transactionId, amount, date }) => ({
        ...{ goalId, transactionId, amount, date, keeps: false },
      })),
      ...missing.map((one) => ({ ...one, goalId, keeps: false })),
    ]
  })
  return {
    steps: steps.filter(({ amount }) => amount !== 0),
    emptied: all
      .filter(({ holds, missing }) => holds === 0 && missing.length > 0)
      .map(({ name }) => name),
    asks: isAnswered ? null : question,
  }
}

/** The months that it takes from here. Null when nobody said how much a month. */
export const monthsToGoal = (
  { target, monthly }: Pick<Goal, "target" | "monthly">,
  holds: Paise,
): number | null => (monthly === null ? null : Math.ceil(Math.max(0, target - holds) / monthly))

const wholeHundred = 100_00
/** What gets there in a year, in whole hundreds. */
export const inOneYear = (target: Paise): Paise =>
  Math.ceil(target / 12 / wholeHundred) * wholeHundred
