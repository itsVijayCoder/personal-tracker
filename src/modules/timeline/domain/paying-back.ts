import { changeOf, type Entry, movesAlike } from "@/modules/money/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Item, ItemState } from "./item"
import { nextOpen, openOccurrences } from "./open"
import type { AccountState, MoneySnapshot } from "./snapshot"

/*
 * What is planned to pay back what is open with somebody. Only what was said is stored. What is left
 * of it is worked out here each time, from what was paid between the two since, and nothing else says
 * what a payment is for.
 */

/** Something that was planned once to pay somebody back, as it was said. */
export interface Plan extends Pick<
  Item,
  "id" | "accountId" | "toAccountId" | "amount" | "startsOn"
> {
  /** The moment at which this amount was said. What was paid before it is not of it. */
  since: number
  /** When it ended, or another amount was said in its place. What was paid until then stays of it. */
  until: number | null
}

/** An entry that moves what is open with somebody. */
export interface Payment extends Pick<
  Entry,
  "id" | "kind" | "accountId" | "toAccountId" | "amount"
> {
  /** The moment from which it is one. */
  since: number
  /** The day of that moment. */
  on: DateKey
}

interface Paid {
  /** What was paid of it, whatever is open. */
  paid: Paise
  /** What is still to be paid of it. */
  left: Paise
  /** The day on which a part of it was paid last. */
  lastPaid: DateKey | null
}

type Held = Pick<MoneySnapshot, "items" | "plans" | "payments"> & {
  accounts: readonly Pick<AccountState, "account" | "balance">[]
}
type Transfer = Pick<Item, "id" | "entryKind" | "accountId" | "toAccountId" | "amount" | "rule">

/** The person of a transfer between you, with what it does to what is open. Null for any other. */
function withPerson(
  { accounts }: Pick<Held, "accounts">,
  { accountId, toAccountId }: Pick<Item, "accountId" | "toAccountId">,
) {
  const [one, other] = accounts.filter(
    ({ account: { id, holder } }) =>
      holder === "person" && (id === accountId || id === toAccountId),
  )
  if (one === undefined || other !== undefined) return null
  return { ...one, way: one.account.id === toAccountId ? 1 : -1 }
}

/** Whether both move money between you and the same person, the same way. */
export function isSameWay(
  facts: Pick<Held, "accounts">,
  one: Pick<Item, "accountId" | "toAccountId">,
  other: Pick<Item, "accountId" | "toAccountId">,
): boolean {
  const [from, to] = [withPerson(facts, one), withPerson(facts, other)]
  return to !== null && from?.account.id === to.account.id && from.way === to.way
}

/** By the day, and on one day what was said first. */
const inOrder = (one: Plan, other: Plan) =>
  one.startsOn.localeCompare(other.startsOn) ||
  one.since - other.since ||
  (one.id < other.id ? -1 : 1)

/**
 * What is left of each plan. Each payment, in the order in which they were stored, goes to the plan
 * with the earliest day of those that were there by then, and what is over to the next one. All plans
 * with one person never pay more than is open, and the latest gives way first.
 */
export function leftOfPlans({
  plans,
  payments,
  accounts,
}: Omit<Held, "items">): ReadonlyMap<string, Paid> {
  const all = plans.toSorted(inOrder).flatMap((plan) => {
    const between = withPerson({ accounts }, plan)
    if (between === null) return []
    const { account, way } = between
    return [{ plan, person: account.id, way, paid: 0, lastPaid: null as DateKey | null }]
  })
  for (const payment of payments.toSorted((one, other) => one.since - other.since)) {
    for (const person of new Set(all.map((one) => one.person))) {
      const change = changeOf(payment, person)
      let over = Math.abs(change)
      for (const one of all) {
        const { since, until, amount } = one.plan
        const isThere = since < payment.since && (until === null || payment.since <= until)
        const takes = Math.min(over, amount - one.paid)
        if (one.person !== person || one.way !== Math.sign(change) || !isThere || takes === 0)
          continue
        one.paid += takes
        one.lastPaid = payment.on
        over -= takes
      }
    }
  }
  const open = new Map(accounts.map(({ account, balance }) => [account.id, balance]))
  return new Map(
    all.map(({ plan, person, way, paid, lastPaid }) => {
      const balance = open.get(person) ?? 0
      const rest = plan.until === null ? plan.amount - paid : 0
      const left = Math.min(rest, Math.max(0, 0 - balance * way))
      open.set(person, balance + way * left)
      return [plan.id, { paid, left, lastPaid }]
    }),
  )
}

/** The same facts, where each plan has what is left of it as its amount. */
export function withPlans<S extends Held>(facts: S): S {
  if (facts.plans.length === 0) return facts
  const all = leftOfPlans(facts)
  return {
    ...facts,
    items: facts.items.map((state) => {
      const amount = all.get(state.item.id)?.left
      return amount === undefined ? state : { ...state, item: { ...state.item, amount } }
    }),
  }
}

/** What was paid between two people, once an entry comes, changes or goes. */
export function paymentsAfter(
  {
    plans,
    payments,
    accounts,
    today,
  }: Pick<MoneySnapshot, "plans" | "payments" | "accounts" | "today">,
  { before, after }: { before?: Entry | undefined; after?: Entry | undefined },
): readonly Payment[] {
  if (plans.length === 0) return payments
  const others = payments.filter(({ id }) => id !== before?.id && id !== after?.id)
  const isPerson = (id: string) =>
    accounts.some(({ account }) => account.id === id && account.holder === "person")
  if (after === undefined || after.date > today || !movesAlike(after, after, isPerson))
    return others
  if (before === undefined || !movesAlike(before, after, isPerson)) {
    // The server stores it after everything that is there.
    return [...others, { ...after, since: Number.MAX_SAFE_INTEGER, on: today }]
  }
  // One that is not known here is older than every plan.
  const known = payments.find(({ id }) => id === before.id)
  return known ? [...others, { ...after, since: known.since, on: known.on }] : others
}

/** How much a transfer can still pay back, and of what. */
export interface Room {
  name: string
  open: Paise
  most: Paise
}

/**
 * How much of what is open with somebody has no plan yet. Null for a transfer that is no plan: it
 * repeats, goes between two people, or does not bring what is open closer to nothing.
 */
export function roomFor(facts: Held, item: Transfer): Room | null {
  if (item.entryKind !== "move" || item.rule.repeats !== "once") return null
  const between = withPerson(facts, item)
  if (between === null) return null
  const { account, balance, way } = between
  const open = 0 - balance * way
  if (open <= 0) return null
  const others = facts.items
    .filter((state) => state.item.since !== null && state.item.id !== item.id)
    .filter((state) => withPerson(facts, state.item)?.account.id === account.id)
  const planned = others.reduce((sum, state) => sum + state.item.amount, 0)
  return { name: account.name, open, most: open - planned }
}

/** Why it cannot be planned, in the words of the form. Null when it can. */
export function tooMuchText(
  facts: Held,
  item: Transfer,
  write: (amount: Paise) => string,
): string | null {
  const room = roomFor(facts, item)
  if (room === null || item.amount <= room.most) return null
  const { name, open, most } = room
  if (most === open) return `${write(open)} is open with ${name}`
  return most > 0
    ? `${write(most)} with ${name} has no day yet`
    : `All that is open with ${name} is planned`
}

/**
 * All of what an entry is filled in for: all that is open with a person, or what is left of a plan,
 * by the id of either. Null when it does not pay that.
 */
export function allOf(
  facts: Held,
  id: string,
  entry: Pick<Entry, "kind" | "accountId" | "toAccountId">,
): Paise | null {
  const state = facts.accounts.find(({ account }) => account.id === id)
  if (state !== undefined) {
    const way = changeOf({ ...entry, amount: 1 }, id)
    return way * state.balance < 0 ? Math.abs(state.balance) : null
  }
  const item = facts.items.find((one) => one.item.id === id)?.item
  if (item === undefined || item.since === null) return null
  return isSameWay(facts, item, entry) ? item.amount : null
}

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
      // One with nothing left is over.
      if (kind !== "move" || amount === 0) return []
      const change = changeOf({ kind, accountId, toAccountId, amount }, id)
      if (change === 0 || Math.sign(change) === Math.sign(balance)) return []
      const waiting = openOccurrences(state, today, today).map(({ due }) => due)
      const next = nextOpen(state, today)
      const due = waiting[0] ?? next
      return due === null ? [] : [{ item: state.item, due, waiting, next }]
    })
    .toSorted((one, other) => one.due.localeCompare(other.due))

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
