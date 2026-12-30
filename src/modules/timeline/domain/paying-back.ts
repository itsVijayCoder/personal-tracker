import { changeOf } from "@/modules/money/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Item, ItemState } from "./item"
import { nextOpen, openOccurrences } from "./open"
import type { AccountState, MoneySnapshot } from "./snapshot"

/** Something that is planned to pay back what is open with a person. */
export interface PayingBack {
  item: Item
  /** Its next day, or the oldest one on which nobody paid. */
  due: DateKey
  /** All of its days up to today that are open. */
  waiting: readonly DateKey[]
  /** The first of its days to come. */
  next: DateKey | null
}

/**
 * What is planned with a person that brings the balance closer to zero, by the day it is due. Once
 * nothing is open any more all of it would turn the balance round, so "Call it even" ends it.
 */
export const payingBack = (
  { items, today }: { items: readonly ItemState[]; today: DateKey },
  { id, balance }: { id: string; balance: Paise },
): readonly PayingBack[] =>
  items
    .flatMap((state): PayingBack[] => {
      const { entryKind: kind, accountId, toAccountId, amount } = state.item
      const change = kind === "move" ? changeOf({ kind, accountId, toAccountId, amount }, id) : 0
      if (change === 0 || Math.sign(change) === Math.sign(balance)) return []
      const waiting = openOccurrences(state, today, today).map(({ due }) => due)
      const next = nextOpen(state, today)
      const due = waiting[0] ?? next
      return due === null ? [] : [{ item: state.item, due, waiting, next }]
    })
    .toSorted((one, other) => one.due.localeCompare(other.due))

type Held = Pick<MoneySnapshot, "items" | "today"> & {
  accounts: readonly Pick<AccountState, "account" | "balance">[]
}

type Transfer = Pick<Item, "id" | "entryKind" | "accountId" | "toAccountId" | "amount" | "rule">

/** The person of a transfer that happens once, with what it does to what is open with them. */
function withPerson({ accounts }: Pick<Held, "accounts">, item: Transfer) {
  const { entryKind: kind, accountId, toAccountId, amount, rule } = item
  if (kind !== "move" || rule.repeats !== "once") return null
  const [one, other] = accounts.filter(
    ({ account }) =>
      account.holder === "person" && (account.id === accountId || account.id === toAccountId),
  )
  // Between two people nobody can say for which of them it is.
  if (one === undefined || other !== undefined) return null
  const { id } = one.account
  return {
    id,
    balance: one.balance,
    change: changeOf({ kind, accountId, toAccountId, amount }, id),
  }
}

const asPlanned = (state: ItemState): ItemState => {
  const { paysBack } = state.item
  return paysBack === null ? state : { ...state, item: { ...state.item, amount: paysBack } }
}
/** The one day of something that happens once. Null when that is settled. */
const openDay = (state: ItemState, today: DateKey): DateKey | null =>
  openOccurrences(state, today, today)[0]?.due ?? nextOpen(state, today)

/**
 * What is planned to pay somebody back never pays more than is still open. What was paid earlier, or
 * is owed no more, is taken from it by its days. It is worked out from what was planned each time, so
 * that an entry which is changed or deleted brings it back.
 */
export function withPaidBack<S extends Held>(snapshot: S): S {
  const { items, accounts, today } = snapshot
  if (items.every(({ item }) => item.paysBack === null)) return snapshot
  const open = new Map(accounts.map(({ account, balance }) => [account.id, balance]))
  const pays = new Map<string, Paise>()
  items
    .filter(({ item }) => item.paysBack !== null)
    .map(asPlanned)
    .flatMap((state) => {
      const due = openDay(state, today)
      return due === null ? [] : [{ item: state.item, order: `${due} ${state.item.id}` }]
    })
    .sort((one, other) => (one.order < other.order ? -1 : 1))
    .forEach(({ item }) => {
      const about = withPerson(snapshot, item)
      if (about === null) return
      const { id, change } = about
      const left = open.get(id) ?? 0
      const isBack = Math.sign(left) === -Math.sign(change)
      const amount = isBack ? Math.min(item.amount, Math.abs(left)) : 0
      open.set(id, left + Math.sign(change) * amount)
      pays.set(item.id, amount)
    })
  return {
    ...snapshot,
    items: items.map((state) => {
      const amount = pays.get(state.item.id) ?? state.item.paysBack ?? state.item.amount
      return amount === state.item.amount ? state : { ...state, item: { ...state.item, amount } }
    }),
  }
}

/**
 * What something new pays back: all of it, when that much is open and nothing else is planned to pay
 * it. More than that lends more, and what repeats may be for something else each time. Null for both,
 * so that never too little is taken as planned.
 */
export function paysBackIn(snapshot: Held, item: Transfer): Paise | null {
  const about = withPerson(snapshot, item)
  if (about === null || Math.sign(about.balance) !== -Math.sign(about.change)) return null
  const planned = snapshot.items
    .filter((state) => state.item.paysBack !== null && state.item.id !== item.id)
    .filter((state) => openDay(state, snapshot.today) !== null)
    .filter((state) => withPerson(snapshot, state.item)?.id === about.id)
    .reduce((sum, state) => sum + state.item.amount, 0)
  return item.amount <= Math.abs(about.balance) - planned ? item.amount : null
}

/** What is still to be paid back with an item. Null when it is for something else, or not known. */
export const leftToPayBack = ({ items }: Pick<Held, "items">, itemId: string): Paise | null =>
  items.find(({ item }) => item.id === itemId && item.paysBack !== null)?.item.amount ?? null

/** What was planned to pay somebody back and has nothing left to pay, with its day. */
export const paidOff = ({ items, today }: Pick<Held, "items" | "today">) =>
  items
    .filter(({ item }) => item.paysBack !== null && item.amount === 0)
    .map(asPlanned)
    .map((state) => ({
      item: state.item,
      waiting: openOccurrences(state, today, today).map(({ due }) => due),
      next: nextOpen(state, today),
    }))

/** Somebody with whom something is open. */
export interface OpenPerson {
  id: string
  name: string
  /** Above zero they owe you, below zero you owe them. */
  balance: Paise
  /** The next day on which some of it is to be paid back. */
  due: DateKey | null
}

/** Everybody with whom something is open, in the order of the lists. */
export const openPeople = (snapshot: MoneySnapshot): readonly OpenPerson[] =>
  snapshot.accounts
    .filter(({ account, balance }) => account.holder === "person" && balance !== 0)
    .map(({ account: { id, name }, balance }) => {
      const [first] = payingBack(snapshot, { id, balance })
      return { id, name, balance, due: first?.due ?? null }
    })
