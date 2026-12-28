import { addMonths } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { OwnAccount, Person } from "./account"
import { behaviourOf } from "./behaviours"
import type { MoneyHistory } from "./months"

/** All that is had and owed, in parts. What is owed is below zero, so that they add up. */
export interface Wealth {
  /** Money to spend and money set aside. */
  inAccounts: Paise
  /** By people, and by the bank of a card or a loan on which too much was paid. */
  owedToYou: Paise
  /** To people. */
  youOwe: Paise
  cards: Paise
  loans: Paise
}

type Holder = Pick<OwnAccount, "id" | "holder" | "behaviour"> | Pick<Person, "id" | "holder">

function partOf(holder: Holder, balance: Paise): keyof Wealth {
  if (holder.holder === "person") return balance < 0 ? "youOwe" : "owedToYou"
  const { owes, addsInterest } = behaviourOf(holder.behaviour)
  if (!owes) return "inAccounts"
  // Money on one card pays nothing of what is owed on another.
  return balance > 0 ? "owedToYou" : addsInterest ? "loans" : "cards"
}

export function wealthIn(all: readonly (Holder & { balance: Paise })[]): Wealth {
  const wealth: Wealth = { inAccounts: 0, owedToYou: 0, youOwe: 0, cards: 0, loans: 0 }
  for (const { balance, ...holder } of all) wealth[partOf(holder, balance)] += balance
  return wealth
}

/** The figure on top of Accounts. What a friend owes is not there yet. */
export const haveIn = ({ inAccounts }: Wealth): Paise => inAccounts

/** Above zero for what is owed. */
export const oweIn = ({ cards, loans, youOwe }: Wealth): Paise => 0 - (cards + loans + youOwe)

/** What would be left if everybody paid. */
export const differenceOf = ({ inAccounts, owedToYou, youOwe, cards, loans }: Wealth): Paise =>
  inAccounts + owedToYou + youOwe + cards + loans

export interface WealthOverTime {
  /** At the end of each month, by its name. The last one is now. Null while no account was known. */
  points: readonly { month: string; wealth: Wealth | null }[]
  /** The own accounts that were only known after the first point. The line jumps where they begin. */
  addedLater: readonly string[]
}

interface Holders {
  accounts: readonly Holder[]
  people: readonly Holder[]
}

/** Null while the lists and the history are not from the same moment. */
export function overTime(
  { months, balances }: MoneyHistory,
  { accounts, people }: Holders,
): WealthOverTime | null {
  const holders = new Map([...accounts, ...people].map((one) => [one.id, one]))
  const known = balances.flatMap(({ accountId, ends }) => {
    const holder = holders.get(accountId)
    return holder === undefined ? [] : [{ holder, ends }]
  })
  const [first] = months
  if (first === undefined || known.length < balances.length) return null

  const own = known.filter(({ holder }) => holder.holder === "me")
  const before = addMonths(`${first.name}-01` as typeof first.start, -1).slice(0, 7)
  const points = [before, ...months.map(({ name }) => name)].map((month, at) => {
    const isKnown = own.some(({ ends }) => ends[at] != null)
    const then = known.map(({ holder, ends }) => ({ ...holder, balance: ends[at] ?? 0 }))
    return { month, wealth: isKnown ? wealthIn(then) : null }
  })
  const begins = points.findIndex(({ wealth }) => wealth !== null)
  const addedLater = own.flatMap(({ holder, ends }) =>
    begins >= 0 && ends[begins] == null ? [holder.id] : [],
  )
  return { points, addedLater }
}
