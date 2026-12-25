import { addDays, type DateKey, daysBetween } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { type Account, behaviourOf, type Entry, openBills } from "@/modules/money/domain"
import {
  type AccountState,
  type Item,
  type ItemState,
  longestGap,
  type MoneySnapshot,
  openOccurrences,
} from "@/modules/timeline/domain"
import { wordsOf } from "./words"

/** What is known of the entry that is being typed. */
export type MatchDraft = Pick<
  Entry,
  "kind" | "accountId" | "toAccountId" | "amount" | "date" | "note" | "categoryId"
>
export interface MatchFacts extends Pick<MoneySnapshot, "today" | "accounts" | "items" | "bills"> {
  /** The payments that the app took for made. The real one takes the place of its guess. */
  assumed: readonly Entry[]
}

/** A date of an item that has not been paid, or that nobody said was paid. */
interface Due {
  due: DateKey
  amount: Paise
  /** The id of the assumed payment that the entry replaces. */
  replaces: string | null
}
export type Match = Due & { isOn: boolean } & (
    { of: "item"; item: Item } | { of: "card-bill"; cardId: string }
  )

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
const isOwed = (accounts: readonly Account[], id: string | null) =>
  accounts.some(
    (account) =>
      account.id === id && account.holder === "me" && behaviourOf(account.behaviour).owes,
  )

function isAbout(draft: MatchDraft, item: Item, accounts: readonly Account[]): boolean {
  if (draft.kind !== item.entryKind) return false
  if (draft.kind === "move") {
    const isSameWay = draft.accountId === item.accountId || isOwed(accounts, item.toAccountId)
    return draft.toAccountId === item.toAccountId && isSameWay
  }
  const sharesCategory = draft.categoryId !== null && draft.categoryId === item.categoryId
  return sharesCategory || sharesWord(draft, item)
}

/** The dates that the entry can be for: all that are overdue, and the nearest of the others. */
function datesFor(draft: MatchDraft, dates: readonly Due[], reach: number, today: DateKey) {
  const isOverdue = ({ due, replaces }: Due) => replaces === null && due < today
  const nearest = dates
    .filter((date) => !isOverdue(date) && daysApart(draft.date, date.due) <= reach)
    .sort((a, b) => daysApart(draft.date, a.due) - daysApart(draft.date, b.due))
  return [...dates.filter(isOverdue), ...nearest.slice(0, 1)]
}

/** How far from its day an item is still looked for: for the main income, half of its period. */
const reachOf = ({ isMainIncome, rule }: Item) =>
  isMainIncome && rule.repeats !== "once" ? Math.floor(longestGap(rule) / 2) : nearby

function datesOf(state: ItemState, until: DateKey, { today, assumed }: MatchFacts): readonly Due[] {
  const { item, settlements } = state
  const guesses = new Set(assumed.map(({ id }) => id))
  const { amount } = item
  return [
    ...openOccurrences(state, today, until).map(({ due }) => ({ due, amount, replaces: null })),
    ...settlements.flatMap(({ date: due, transactionId }) =>
      transactionId !== null && guesses.has(transactionId)
        ? [{ due, amount, replaces: transactionId }]
        : [],
    ),
  ]
}

/** The bills of one card, and the payments that were assumed for them. */
function billsOf(
  { account, balance }: AccountState,
  { bills, assumed }: MatchFacts,
): readonly Due[] {
  const own = bills.filter(({ accountId }) => accountId === account.id)
  const guesses = assumed.filter(({ toAccountId, itemId }) => {
    return toAccountId === account.id && itemId === null
  })
  return [
    ...openBills(own, Math.max(0, -balance)).map(({ dueDate: due, left: amount }) => {
      return { due, amount, replaces: null }
    }),
    ...guesses.map(({ date: due, amount, id: replaces }) => ({ due, amount, replaces })),
  ]
}

/**
 * What an entry may be paying, the likeliest first: "This is your rent". Only the first can be on,
 * as an entry pays one thing, and only when the amounts are alike. The others wait to be switched
 * on, so that a small payment never settles a large bill without a question.
 */
export function matchItems(draft: MatchDraft, facts: MatchFacts): readonly Match[] {
  const { today, items } = facts
  const accounts = facts.accounts.map(({ account }) => account)
  const from = draft.date > today ? draft.date : today
  const isOn = ({ amount }: Due) => isAlike(draft.amount, amount)

  const found = items.flatMap((state): Match[] => {
    const { item } = state
    if (!isAbout(draft, item, accounts)) return []
    const reach = reachOf(item)
    const dates = datesFor(draft, datesOf(state, addDays(from, reach), facts), reach, today)
    return dates.map((date) => ({ of: "item", item, ...date, isOn: isOn(date) }))
  })
  // Only a transfer goes to another account.
  const target = facts.accounts.find(({ account }) => account.id === draft.toAccountId)
  if (target?.account.holder === "me" && target.account.card !== null) {
    const cardId = target.account.id
    for (const date of datesFor(draft, billsOf(target, facts), nearby, today)) {
      found.push({ of: "card-bill", cardId, ...date, isOn: isOn(date) })
    }
  }

  const days = ({ due }: Match) => daysApart(draft.date, due)
  const isNamed = (match: Match) => match.of === "item" && sharesWord(draft, match.item)
  // The last order counts most.
  return found
    .sort((a, b) => days(a) - days(b))
    .sort((a, b) => Number(isNamed(b)) - Number(isNamed(a)))
    .sort((a, b) => Number(b.isOn) - Number(a.isOn))
    .map((match, index) => ({ ...match, isOn: match.isOn && index === 0 }))
}
