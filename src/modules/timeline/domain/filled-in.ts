import { changeOf, countsAfter, type Entry } from "@/modules/money/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { cappedBy } from "./check-rows"
import { paymentsOf } from "./item"
import { amountDue } from "./movements"
import { isSameWay } from "./paying-back"
import type { MoneySnapshot } from "./snapshot"
import { accountsAfter } from "./with-entry"

/** What an amount stands for that the app filled in and nobody typed. */
export interface Filled {
  /**
   * A person, for all that is open. A loan, for its monthly payment. What is planned, for what is
   * left of it. Any other account, for what that is short of or owes.
   */
  fills: string
  /** The date of what is planned, where that has dates. */
  due?: DateKey | undefined
  /** The payment that the app took as made, where the entry takes its place. */
  instead?: Entry | null | undefined
}

/** All of it, whatever a loan can take. Null when the entry does not pay that. */
function allOf(facts: MoneySnapshot, entry: Entry, { fills, due, instead }: Filled): Paise | null {
  const { accounts, items } = facts
  const state = accounts.find(({ account }) => account.id === fills)
  if (state?.account.holder === "me") {
    if (entry.toAccountId !== fills) return null
    // Whoever knows what a card or any other account needs looks at that.
    if (state.account.loan === null) return entry.amount
    return (instead ?? paymentsOf(items, fills)[0]?.item)?.amount ?? null
  }
  if (instead) return instead.amount
  if (state !== undefined) {
    const way = changeOf({ ...entry, amount: 1 }, fills)
    return way * state.balance < 0 ? Math.abs(state.balance) : null
  }
  const item = items.find((one) => one.item.id === fills)?.item
  if (item === undefined) return null
  if (item.since !== null) return isSameWay(facts, item, entry) ? item.amount : null
  // For no date of it, it is still what was planned. What is owed now is what was left after a payment
  // that the figure had already.
  const isIn = accounts.some(
    ({ account, check }) => account.id === entry.toAccountId && !countsAfter(check, entry),
  )
  return due === undefined || isIn ? item.amount : amountDue(facts, { itemId: fills, due })
}

/**
 * The amount of an entry that the app fills in, worked out from the facts of now on the screen and on
 * the server alike. A loan is never paid more than it can take on the day of the entry. Null when the
 * entry does not pay what it is filled in for.
 */
export function filledIn(facts: MoneySnapshot, entry: Entry, filled: Filled): Paise | null {
  const amount = allOf(facts, entry, filled)
  const { today } = facts
  // What is planned to pay a person back is what was said of it.
  const isPlanned = entry.date > today && entry.toAccountId !== filled.fills
  if (amount === null || isPlanned) return amount
  const before = filled.instead ?? undefined
  const accounts = accountsAfter(facts.accounts, { before }, today)
  return cappedBy({ ...facts, accounts }, { ...entry, amount }).amount
}
