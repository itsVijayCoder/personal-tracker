import { changeOf, type Entry } from "@/modules/money/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Item, ItemState, Part, Settlement } from "./item"
import { nextOpen, openOccurrences, type Sides } from "./open"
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
      // One with nothing left stays among the facts until its day is over.
      if (amount === 0) return []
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

type Plan = NonNullable<ItemState["plan"]>

/** All that was planned to pay somebody back, with what was said to pay it. */
const planOf = ({ item, plan }: ItemState): Plan => plan ?? { amount: item.amount, parts: [] }
const asPlanned = (state: ItemState): ItemState =>
  state.item.paysBack === null
    ? state
    : { ...state, item: { ...state.item, amount: planOf(state).amount } }

type IsPerson = Sides["isPerson"]

const personsIn = ({ accounts }: { accounts: readonly Pick<AccountState, "account">[] }) => {
  const ids = new Set(
    accounts.flatMap(({ account }) => (account.holder === "person" ? [account.id] : [])),
  )
  return (id: string) => ids.has(id)
}

/** What was paid of it. What came from or went to somebody else changes nothing between the two. */
function paidOf(state: ItemState, isPerson: IsPerson): Paise {
  const { accountId, toAccountId } = state.item
  return planOf(state)
    .parts.filter((part) =>
      isPerson(accountId) ? part.accountId === accountId : part.toAccountId === toAccountId,
    )
    .reduce((sum, { amount }) => sum + amount, 0)
}

/** What nobody has paid of it yet, whatever is open with the person. */
const restOf = (state: ItemState, isPerson: IsPerson): Paise =>
  Math.max(0, planOf(state).amount - paidOf(state, isPerson))

/** The one day of something that happens once. Null when that is settled. */
const openDay = (state: ItemState, today: DateKey): DateKey | null =>
  openOccurrences(state, today, today)[0]?.due ?? nextOpen(state, today)

/**
 * What is planned to pay somebody back. What was said to pay one is taken from that one. All of them
 * together never pay more than is still open: what was paid beside them, or is owed no more, is taken
 * from them by their days. It is worked out from what was planned each time, so that an entry which is
 * changed or deleted brings it back.
 */
export function withPaidBack<S extends Held>(snapshot: S): S {
  const { items, accounts, today } = snapshot
  if (items.every(({ item }) => item.paysBack === null)) return snapshot
  const isPerson = personsIn(snapshot)
  const open = new Map(accounts.map(({ account, balance }) => [account.id, balance]))
  const pays = new Map<string, Paise>()
  items
    .filter(({ item }) => item.paysBack !== null)
    .map(asPlanned)
    .flatMap((state) => {
      const due = openDay(state, today)
      const rest = restOf(state, isPerson)
      return due === null ? [] : [{ item: state.item, rest, order: `${due} ${state.item.id}` }]
    })
    .sort((one, other) => (one.order < other.order ? -1 : 1))
    .forEach(({ item, rest }) => {
      const about = withPerson(snapshot, item)
      if (item.paysBack === 0 || about === null) {
        pays.set(item.id, rest)
        return
      }
      const { id, change } = about
      const left = open.get(id) ?? 0
      const isBack = Math.sign(left) === -Math.sign(change)
      const amount = isBack ? Math.min(rest, Math.abs(left)) : 0
      open.set(id, left + Math.sign(change) * amount)
      pays.set(item.id, amount)
    })
  return {
    ...snapshot,
    items: items.map((state) => {
      if (state.item.paysBack === null) return state
      const plan = planOf(state)
      const amount = pays.get(state.item.id) ?? plan.amount
      return { ...state, item: { ...state.item, amount }, plan }
    }),
  }
}

/** What one entry changes of a plan: `was` before it came, changed or went, and `now` after that. */
interface PlanStep {
  was: ItemState
  now: ItemState
  /** The entry that pays it now, if there is one. */
  by: Pick<Entry, "id" | "assumed"> | null
  /** It takes the place of an assumed payment, and is not less. */
  inFull?: boolean
}

/**
 * What is said of the day of a plan after that. It is paid once all of it is, or by time. Less than
 * was paid before opens it again, also when its day had passed with nothing left (`overBy`), but not
 * when somebody skipped it. Null when what was said of it holds: a part says nothing, as what is left
 * is worked out. One that has ended, or was moved to another day, has no day of its own.
 */
export function dayOfPlan(
  { was, now, by, inFull = false }: PlanStep,
  isPerson: IsPerson,
): Settlement | null {
  const { id: itemId, startsOn: date, endsOn } = now.item
  if (endsOn !== null && endsOn < date) return null
  const known = now.settlements.find((one) => one.date === date)
  const [before, rest] = [restOf(was, isPerson), restOf(now, isPerson)]
  const reopened = { itemId, date, result: "reopened", transactionId: null } as const
  const paidBy = ({ id }: Pick<Entry, "id">) =>
    ({ itemId, date, result: "paid", transactionId: id }) as const
  if (known === undefined || known.result === "reopened") {
    return by && (rest === 0 || inFull || by.assumed) ? paidBy(by) : null
  }
  if (known.result === "skipped") return null
  if (rest > before) return reopened
  const { parts } = planOf(now)
  if (parts.some(({ id }) => id === known.transactionId)) return null
  // The entry that ended it is gone, and what the others pay is all of it still.
  const payer = by ?? parts.at(-1)
  return payer ? paidBy(payer) : reopened
}

/** A plan once `before` pays nothing of it any more, and `after` does. */
export const withPart = (state: ItemState, before: Part | null, after: Part | null): ItemState => {
  const plan = planOf(state)
  const parts = plan.parts.filter(({ id }) => id !== before?.id && id !== after?.id)
  return { ...state, plan: { ...plan, parts: after === null ? parts : [...parts, after] } }
}

/**
 * Some plans as they stood, for good: somebody said that another payment is something else. So they are
 * paid whatever is open, with what was still to pay.
 */
export function asItStood(
  { items, accounts }: Pick<Held, "items" | "accounts">,
  { today, notFor }: { today: DateKey; notFor: readonly string[] },
): ReadonlyMap<string, ItemState> {
  const isPerson = personsIn({ accounts })
  return new Map(
    items
      .filter(({ item }) => notFor.includes(item.id) && (item.paysBack ?? 0) > 0)
      .filter((state) => state.item.amount > 0 && openDay(state, today) !== null)
      .map((state) => {
        const plan = { ...planOf(state), amount: state.item.amount + paidOf(state, isPerson) }
        return [state.item.id, { ...state, item: { ...state.item, paysBack: 0 }, plan }]
      }),
  )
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
    .filter((state) => (state.item.paysBack ?? 0) > 0 && state.item.id !== item.id)
    .filter((state) => openDay(state, snapshot.today) !== null)
    .filter((state) => withPerson(snapshot, state.item)?.id === about.id)
    .reduce((sum, state) => sum + state.item.amount, 0)
  return item.amount <= Math.abs(about.balance) - planned ? item.amount : null
}

/** What is still to be paid back with an item. Null when it is for something else, or not known. */
export const leftToPayBack = ({ items }: Pick<Held, "items">, itemId: string): Paise | null =>
  items.find(({ item }) => item.id === itemId && item.paysBack !== null)?.item.amount ?? null

/** What was paid of one that is there, as far as that counts for what it is changed to. */
export function paidOfPlan(
  snapshot: Held,
  change: Pick<Item, "id" | "accountId" | "toAccountId">,
): Paise {
  const state = snapshot.items.find(({ item }) => item.id === change.id && item.paysBack !== null)
  return state === undefined
    ? 0
    : paidOf({ ...state, item: { ...state.item, ...change } }, personsIn(snapshot))
}

/** What was planned to pay somebody back and has nothing left to pay, with its day. */
export const paidOff = ({ items, today }: Pick<Held, "items" | "today">) =>
  items
    .filter(({ item }) => item.paysBack !== null && item.amount === 0)
    .map(asPlanned)
    .map((state) => ({
      ...{ item: state.item, plan: state.plan },
      waiting: openOccurrences(state, today, today).map(({ due }) => due),
      next: nextOpen(state, today),
    }))

/**
 * What is said of the day of a plan that passed with nothing left. Its last part has paid it, so that
 * it comes back when a part becomes less. Without one it is skipped, as when somebody says so.
 */
export function overBy(
  { parts = [] }: Partial<Pick<Plan, "parts">>,
  settlements: readonly Pick<Settlement, "transactionId">[],
): Pick<Settlement, "result" | "transactionId"> {
  const pays = new Set(settlements.map(({ transactionId }) => transactionId))
  const last = parts.findLast(({ id }) => !pays.has(id))
  return last
    ? { result: "paid", transactionId: last.id }
    : { result: "skipped", transactionId: null }
}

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
