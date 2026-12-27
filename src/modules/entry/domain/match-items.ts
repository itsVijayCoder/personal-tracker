import type { DateKey } from "@/shared/date"
import { addDays, daysBetween } from "@/shared/date"
import type { Paise } from "@/shared/money"
import {
  assumedFor,
  behaviourOf,
  type CardBill,
  type Entry,
  openBills,
} from "@/modules/money/domain"
import {
  type AccountState,
  type Item,
  type ItemState,
  longestGap,
  type MoneySnapshot,
  openOccurrences,
  settledDays,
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
  /** The assumed payments that the entry replaces. There can be more than one for a card bill. */
  replaces: readonly Entry[]
  /** How many days away from it an entry can still be for it. */
  reach: number
}

type Target =
  | { of: "item"; item: Item }
  | {
      of: "card-bill"
      /** Of the card. */
      name: string
      statementDate: DateKey
      /** What is left on the bill without the assumed payments. */
      left: Paise
    }

export type Match = Omit<Due, "reach"> &
  Target & {
    /** Of the item, or of the card. Who says that it is not this means no date of it. */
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
const isAlike = (one: Paise, other: Paise) =>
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

function isAbout(draft: MatchDraft, item: Item, facts: MoneySnapshot): boolean {
  if (draft.kind !== item.entryKind) return false
  if (draft.kind === "move") {
    const isSameWay = draft.accountId === item.accountId || isOwed(facts, item.toAccountId)
    return draft.toAccountId === item.toAccountId && isSameWay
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

function datesOf(state: ItemState, from: DateKey, { today, assumed }: MoneySnapshot) {
  const { item, settlements } = state
  const { amount, rule, isMainIncome } = item
  const half = Math.floor(longestGap(rule) / 2)
  // For the main income, half of its period.
  const reach = isMainIncome && rule.repeats !== "once" ? half : nearby
  const until = addDays(from, reach)
  return [
    ...openOccurrences(state, today, until).map(({ due }) => ({
      ...{ due, amount, reach, replaces: [] },
    })),
    ...settlements.flatMap(({ date: due, transactionId }) => {
      const replaces = assumed.filter(({ id }) => id === transactionId)
      const late = rule.repeats === "once" ? settledDays : Math.max(nearby, half)
      return replaces.length > 0 ? [{ due, amount, replaces, reach: late }] : []
    }),
  ]
}

/** The open bills of a card, oldest first. */
export function openOn({ accounts, bills }: MoneySnapshot, cardId: string) {
  const balance = accounts.find(({ account }) => account.id === cardId)?.balance ?? 0
  const own = bills.filter(({ accountId }) => accountId === cardId)
  return openBills(own, Math.max(0, -balance))
}

/** All bills of a card, each with what is left on it. */
export function billsOn(snapshot: MoneySnapshot, cardId: string) {
  const open = new Map(openOn(snapshot, cardId).map((bill) => [bill.statementDate, bill.left]))
  return snapshot.bills
    .filter(({ accountId }) => accountId === cardId)
    .map((bill) => ({ ...bill, left: open.get(bill.statementDate) ?? 0 }))
}

/** What a bill takes today. A payment that the app took for made is still to be paid. */
export function leftOnBill(snapshot: MoneySnapshot, cardId: string, statementDate: DateKey): Paise {
  const isThis = (one: CardBill) => one.accountId === cardId && one.statementDate === statementDate
  const guesses = snapshot.bills
    .filter(isThis)
    .flatMap((bill) => assumedFor(snapshot.assumed, bill))
  const without = guesses.reduce((all, before) => withEntry(all, { before }), snapshot)
  return openOn(without, cardId).find(isThis)?.left ?? 0
}

/** The bills of one card that can take a transfer of that day, open or assumed. */
function billsFor(
  { date }: MatchDraft,
  { account }: AccountState,
  snapshot: MoneySnapshot,
): readonly (Due & Pick<Extract<Target, { of: "card-bill" }>, "statementDate" | "left">)[] {
  const open = openOn(snapshot, account.id)
  return snapshot.bills
    .filter(({ accountId, statementDate }) => accountId === account.id && date > statementDate)
    .flatMap((bill) => {
      const { statementDate, dueDate: due } = bill
      const replaces = assumedFor(snapshot.assumed, bill)
      const left = leftOnBill(snapshot, account.id, statementDate)
      const guessed = replaces.reduce((sum, { amount }) => sum + amount, 0)
      if (left === 0 && guessed === 0) return []
      // With no other bill to pay, a transfer is hardly for anything else, however late.
      const reach = guessed > 0 && open.length === 0 ? Infinity : nearby
      return [{ due, statementDate, left, amount: left === 0 ? guessed : left, replaces, reach }]
    })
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
  const toMatch = (id: string, target: Target, date: Omit<Due, "reach">): Match => {
    const { due, amount, replaces } = date
    const isClose = isAlike(draft.amount, amount)
    const isAssumed = replaces.length > 0
    // An open bill of a card needs no question: whatever reaches the card is paid of it.
    const asks =
      (isClose && (target.of === "item" || isAssumed)) ||
      (isAssumed && isOwed(facts, draft.toAccountId))
    return { ...target, id, due, amount, replaces, asks, isAlike: isClose, isOn: isClose }
  }

  const found = items.flatMap((state): readonly Match[] => {
    const { item } = state
    if (!isAbout(draft, item, facts)) return []
    return datesFor(draft, datesOf(state, from, facts), today).map((date) =>
      toMatch(item.id, { of: "item", item }, date),
    )
  })
  // Only a transfer goes to another account.
  const target = facts.accounts.find(({ account }) => account.id === draft.toAccountId)
  const bills =
    target?.account.holder === "me" && target.account.card !== null
      ? datesFor(draft, billsFor(draft, target, facts), today).map((date) => {
          const { statementDate, left } = date
          return toMatch(
            target.account.id,
            { of: "card-bill", name: target.account.name, statementDate, left },
            date,
          )
        })
      : []

  const days = ({ due }: Match) => daysApart(draft.date, due)
  const isNamed = (match: Match) => match.of === "item" && sharesWord(draft, match.item)
  // The last order counts most. A planned transfer to a card says more than the bill it pays.
  return [...found, ...bills]
    .sort((a, b) => days(a) - days(b))
    .sort((a, b) => Number(isNamed(b)) - Number(isNamed(a)))
    .sort((a, b) => Number(b.isOn) - Number(a.isOn))
    .sort((a, b) => Number(b.of === "item") - Number(a.of === "item"))
    .sort((a, b) => Number(b.asks) - Number(a.asks))
    .map((match, index) => ({ ...match, isOn: match.isOn && index === 0 }))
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
