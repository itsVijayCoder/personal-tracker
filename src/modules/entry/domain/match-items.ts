import type { DateKey } from "@/shared/date"
import { addDays, daysBetween } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { behaviourOf, type Entry, paysTheSame } from "@/modules/money/domain"
import {
  filledIn,
  type Item,
  type ItemState,
  longestGap,
  type MoneySnapshot,
  openOccurrences,
  plannedUntil,
  settledDays,
  sidesIn,
  withEntry,
} from "@/modules/timeline/domain"
import { wordsOf } from "./words"

/** What is known of the entry that is being typed. */
export type MatchDraft = Pick<
  Entry,
  "kind" | "accountId" | "toAccountId" | "amount" | "date" | "note" | "categoryId"
>

/** Something that has not been paid, or that nobody said was paid. */
interface Due {
  due: DateKey
  amount: Paise
  /** The assumed payment that the entry replaces, if there is one. */
  replaces: readonly Entry[]
  /** How many days away from it an entry can still be for it. */
  reach: number
}

export interface Match extends Omit<Due, "reach"> {
  item: Item
  /** Of the item. Who says that it is not this means no date of it. */
  id: string
  /** It looks so much like it that nothing is stored before somebody says whether it is. */
  asks: boolean
  /** Neither amount is more than a fifth above the other. */
  isAlike: boolean
  /** Switched on until somebody says something else. */
  isOn: boolean
}

/** Days between an entry and what it pays. */
const nearby = 7

/** Words that are part of many names and tell nothing. */
const empty = new Set(
  wordsOf("bill payment pay paid monthly yearly the my for to of and from with"),
)

const daysApart = (one: DateKey, other: DateKey) => Math.abs(daysBetween(one, other))

/** Neither is more than a fifth above the other. */
export const isAlike = (one: Paise, other: Paise) =>
  Math.abs(one - other) * 5 <= Math.min(Math.abs(one), Math.abs(other))

function sharesWord({ note }: MatchDraft, { name }: Item): boolean {
  const words = new Set(wordsOf(name).filter((word) => !empty.has(word)))
  return wordsOf(note).some((word) => words.has(word))
}

/** Whether what is paid into an account pays off a debt, as with a card or a loan. */
const isOwed = ({ accounts }: MoneySnapshot, id: string | null) =>
  accounts.some(
    ({ account }) =>
      account.id === id && account.holder === "me" && behaviourOf(account.behaviour).owes,
  )

export const loanIn = ({ accounts }: Pick<MoneySnapshot, "accounts">, id: string | null) =>
  accounts.find(({ account }) => account.id === id && account.holder === "me" && account.loan)

function isAbout(draft: MatchDraft, item: Item, facts: MoneySnapshot): boolean {
  // Whatever is paid back is of what was planned for it, so nobody is asked.
  if (draft.kind !== item.entryKind || item.since !== null) return false
  if (draft.kind === "move") {
    // What a person pays into a loan is not its payment, which comes from an account of yours.
    const isPayer = paysTheSame({ ...item, kind: item.entryKind }, draft, sidesIn(facts).isPerson)
    return isPayer && (draft.accountId === item.accountId || isOwed(facts, item.toAccountId))
  }
  const sharesCategory = draft.categoryId !== null && draft.categoryId === item.categoryId
  return sharesCategory || sharesWord(draft, item)
}

/** The dates that the entry can be for: all that are overdue, and the nearest of the others. */
function datesFor<Date extends Due>(draft: MatchDraft, dates: readonly Date[], today: DateKey) {
  const isOverdue = ({ due, replaces }: Due) => replaces.length === 0 && due < today
  const nearest = dates
    .filter((date) => !isOverdue(date) && daysApart(draft.date, date.due) <= date.reach)
    .sort((a, b) => daysApart(draft.date, a.due) - daysApart(draft.date, b.due))
  return [...dates.filter(isOverdue), ...nearest.slice(0, 1)]
}

/**
 * Whether a date is still to be paid. One of a loan on which nothing is owed, or was owed then, is
 * not, though nobody settled it. The job leaves it out by the same rule.
 */
function missingIn(facts: MoneySnapshot, item: Item): (due: DateKey) => boolean {
  const { today } = facts
  const loan = loanIn(facts, item.toAccountId)
  if (loan === undefined) return () => true
  if (loan.balance >= 0) return () => false
  const missed = new Set(
    plannedUntil(facts, today).flatMap((move) => (move.item.id === item.id ? [move.due] : [])),
  )
  return (due) => due >= today || missed.has(due)
}

function datesOf(state: ItemState, from: DateKey, facts: MoneySnapshot) {
  const { today, assumed } = facts
  const { item, settlements } = state
  const { amount, rule, isMainIncome } = item
  const half = Math.floor(longestGap(rule) / 2)
  // For the main income, half of its period.
  const reach = isMainIncome && rule.repeats !== "once" ? half : nearby
  const isMissing = missingIn(facts, item)
  const dates = openOccurrences(state, today, addDays(from, reach))
  return [
    ...dates
      .filter(({ due }) => isMissing(due))
      .map(({ due }) => ({ due, amount, reach, replaces: [] })),
    ...settlements.flatMap(({ date: due, transactionId }) => {
      const replaces = assumed.filter(({ id }) => id === transactionId)
      const late = rule.repeats === "once" ? settledDays : Math.max(nearby, half)
      return replaces.map(({ amount }) => ({ due, amount, replaces, reach: late }))
    }),
  ]
}

/**
 * What an entry may be paying, the likeliest first: "This is your rent". Only the first can be on,
 * as an entry pays one thing, and only when the amounts are alike. The others wait to be switched
 * on, so that a small payment never settles a large bill without a question.
 *
 * Whatever is paid to a card or a loan pays off what is owed. So where the app took such a payment
 * for made, any amount is asked about, or it would count twice.
 */
export function matchItems(draft: MatchDraft, facts: MoneySnapshot): readonly Match[] {
  const { today, items } = facts
  const from = draft.date > today ? draft.date : today
  const toMatch = (item: Item, { due, amount, replaces }: Due): Match => {
    const isClose = isAlike(draft.amount, amount)
    const asks = isClose || (replaces.length > 0 && isOwed(facts, draft.toAccountId))
    const { id } = item
    return { id, item, due, amount, replaces, asks, isAlike: isClose, isOn: isClose }
  }

  const found = items.flatMap((state): readonly Match[] => {
    const { item } = state
    if (!isAbout(draft, item, facts)) return []
    return datesFor(draft, datesOf(state, from, facts), today).map((date) => toMatch(item, date))
  })

  const days = ({ due }: Match) => daysApart(draft.date, due)
  const isNamed = ({ item }: Match) => sharesWord(draft, item)
  // The last order counts most.
  return found
    .toSorted((a, b) => days(a) - days(b))
    .sort((a, b) => Number(isNamed(b)) - Number(isNamed(a)))
    .sort((a, b) => Number(b.isOn) - Number(a.isOn))
    .sort((a, b) => Number(b.asks) - Number(a.asks))
    .map((match, index) => ({ ...match, isOn: match.isOn && index === 0 }))
}

/** One date of an item that somebody opened the screen for, and which way its money goes. */
export interface Opened extends Pick<Entry, "kind" | "accountId" | "toAccountId"> {
  itemId: string
  due: DateKey
}

/**
 * Why that date is not open any more: somebody said what became of it, on another device or with
 * this very entry, nothing is owed on its loan, or it is not in the facts, as when it was settled
 * long ago.
 */
export type Answered = "paid" | "skipped" | "stored" | "cleared" | "gone"

/** The date that the screen was opened for. Null for an entry that has become something else. */
export function matchOpened(
  entry: Entry,
  opened: Opened,
  snapshot: MoneySnapshot,
): Match | Answered | null {
  const { itemId, due } = opened
  const { items, assumed, today } = snapshot
  const { isPerson } = sidesIn(snapshot)
  if (!paysTheSame(opened, entry, isPerson) || entry.date > today) return null
  const state = items.find(({ item }) => item.id === itemId)
  if (state === undefined) return "gone"

  const { item, settlements } = state
  const settled = settlements.find(({ date }) => date === due)
  // A payment that the app only assumed gives way to a real one.
  const replaces = assumed.filter(({ id }) => id === settled?.transactionId)
  if (settled !== undefined && settled.result !== "reopened" && replaces.length === 0) {
    return settled.transactionId === entry.id ? "stored" : settled.result
  }
  const [instead] = replaces
  const isOpen = instead ?? openOccurrences(state, today, today).some((one) => one.due === due)
  // It may go elsewhere by now.
  if (!isOpen || !paysTheSame({ ...item, kind: item.entryKind }, entry, isPerson)) return "gone"
  const amount = filledIn(snapshot, entry, { fills: itemId, due, instead })
  if (!amount) return "cleared"
  const on = { asks: true, isOn: true, isAlike: isAlike(entry.amount, amount) }
  return { id: item.id, item, due, amount, replaces, ...on }
}

/**
 * What an entry may be paying, as if its state before were not there. One that pays something
 * already, or that lies ahead, pays nothing else. What it looked like before is not asked again.
 */
export function matchesOf(
  entry: Entry,
  before: Entry | null,
  snapshot: MoneySnapshot,
): readonly Match[] {
  if (entry.itemId !== null || entry.date > snapshot.today) return []
  if (before === null) return matchItems(entry, snapshot)
  const without = withEntry(snapshot, { before })
  const known = new Set(matchItems(before, without).flatMap(({ asks, id }) => (asks ? [id] : [])))
  return matchItems(entry, without).map((match) =>
    known.has(match.id) ? { ...match, asks: false, isOn: false } : match,
  )
}

/** What has to be settled before an entry is stored. `notFor` is what somebody said it is not. */
export const doubtsAbout = (
  entry: Entry,
  { before, notFor = [] }: { before: Entry | null; notFor?: readonly string[] | undefined },
  snapshot: MoneySnapshot,
): readonly Match[] =>
  matchesOf(entry, before, snapshot).filter(({ asks, id }) => asks && !notFor.includes(id))
