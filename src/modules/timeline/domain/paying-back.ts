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

interface Held extends Pick<MoneySnapshot, "items"> {
  accounts: readonly Pick<AccountState, "account" | "balance">[]
}

const planOnce = (items: readonly ItemState[]) =>
  items.filter(({ item }) => item.rule.repeats === "once")

/**
 * What is planned once to pay somebody back never pays more than is still open. So when less is
 * open than before, whatever fitted into it goes down to what is left, by its days, and to nothing
 * at the end. What was more than was open lends more, and what repeats may be for something else
 * each time. Both stay, so that never too little is taken as planned.
 */
export const paidSooner = (
  before: Held & Pick<MoneySnapshot, "today">,
  now: Held,
): readonly (PayingBack & { pays: Paise })[] =>
  before.accounts.flatMap(({ account: { id, holder }, balance }) => {
    if (holder !== "person" || balance === 0) return []
    const held = now.accounts.find(({ account }) => account.id === id)?.balance ?? 0
    let left = Math.max(0, Math.sign(balance) * held)
    let open = Math.abs(balance)
    if (left >= open) return []
    const { today } = before
    const fitted = new Set<string>()
    for (const { item } of payingBack({ items: planOnce(before.items), today }, { id, balance })) {
      if (item.amount > open) continue
      open -= item.amount
      fitted.add(item.id)
    }
    return payingBack({ items: planOnce(now.items), today }, { id, balance }).flatMap((one) => {
      if (!fitted.has(one.item.id)) return []
      const pays = Math.min(one.item.amount, left)
      left -= pays
      return pays === one.item.amount ? [] : [{ ...one, pays }]
    })
  })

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
