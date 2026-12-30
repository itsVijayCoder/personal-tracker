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

/** What all goals rest on, at one moment. */
export interface GoalFacts {
  goals: readonly Goal[]
  sums: readonly GoalSum[]
  /** The corrections of each goal. */
  corrected: readonly OfGoal[]
  /** Your own accounts that are set aside. */
  aside: readonly { id: string; balance: Paise }[]
}

/** Whether what is moved to an account counts as saved. Goals are made of what is in these. */
export const isSetAside = (behaviour: BehaviourId | null): boolean =>
  behaviour !== null && behaviourOf(behaviour).monthFlow === "saved"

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

export interface Held {
  /** Never less than nothing. */
  holds: Paise
  /** How much more was taken out than was ever put in. What is put by next covers that first. */
  short: Paise
}
/**
 * What a goal holds: its opening, its entries and its corrections, added up. The sum may be below
 * nothing, and nothing is stored for that. So no order of days, of typing or of rows matters.
 */
export function heldIn(goal: Goal, facts: GoalFacts): Held {
  const sum = goal.status === "ended" ? 0 : putInto(goal, facts)
  return { holds: Math.max(0, sum), short: Math.max(0, 0 - sum) }
}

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
    facts.goals.reduce((sum, goal) => sum + heldIn(goal, facts).holds, 0),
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
}
export interface GoalsKept {
  /** What has to be stored with the change. */
  steps: readonly GoalStep[]
  /** The goals that are short by it, or by more than they were, by name. They hold nothing now. */
  emptied: readonly string[]
  /** Asked before anything is stored. Null when there is nothing to ask. */
  asks: GoalsQuestion | null
}

/**
 * What a change makes of the goals, so that they never hold what is not there. It is given
 * everything as it was and as it will be, with all that follows from the change.
 *
 * `kept` are the corrections among the changes that say `keeps`, below zero for what is taken back.
 * An account that is set aside from now on, or no longer, gives its past entries another meaning.
 * Each goal still holds what it held, so only what these entries mean differently is corrected.
 */
export function keepGoals(
  before: GoalFacts,
  after: GoalFacts,
  { kept, from }: { kept: readonly OfGoal[]; from: readonly FromGoal[] | undefined },
): GoalsKept {
  const all = after.goals.map((goal) => {
    const { id, name } = goal
    const meant = entriesOf(id, before.sums, before) - entriesOf(id, before.sums, after)
    const keeps = meant - sumFor(id, kept)
    const corrected = [...after.corrected, { goalId: id, amount: keeps }]
    const was = before.goals.find((one) => one.id === id)
    const wasShort = was === undefined ? 0 : heldIn(was, before).short
    const { holds, short } = heldIn(goal, { ...after, corrected })
    return { id, name, keeps, holds, isEmptied: short > wasShort }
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
  const steps = [
    ...all.map(({ id: goalId, keeps }) => ({ goalId, amount: keeps, keeps: true })),
    ...(isAnswered ? from : []).map(({ goalId, amount }) => ({
      ...{ goalId, amount: -amount, keeps: false },
    })),
  ]
  return {
    steps: steps.filter(({ amount }) => amount !== 0),
    emptied: all.filter(({ isEmptied }) => isEmptied).map(({ name }) => name),
    asks: isAnswered ? null : question,
  }
}

/** What is to be put by until it is reached, with what only covers that it is short. */
export const leftToSave = ({ target, holds, short }: Pick<Goal, "target"> & Held): Paise =>
  Math.max(0, target - holds + short)

/** The months that it takes from here. Null when nobody said how much a month. */
export const monthsToGoal = (goal: Pick<Goal, "target" | "monthly"> & Held): number | null =>
  goal.monthly === null ? null : Math.ceil(leftToSave(goal) / goal.monthly)

const wholeHundred = 100_00
/** What gets there in a year, in whole hundreds. */
export const inOneYear = (target: Paise): Paise =>
  Math.ceil(target / 12 / wholeHundred) * wholeHundred
