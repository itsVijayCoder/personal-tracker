import { changeOf, countsAfter, type Entry, paysTheSame } from "@/modules/money/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { cappedBy } from "./check-rows"
import { paymentsOf } from "./item"
import { amountDue, sidesIn } from "./movements"
import { isSameWay } from "./paying-back"
import type { MoneySnapshot } from "./snapshot"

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

/**
 * The amount of an entry that the app fills in, worked out from the facts of now on the screen and on
 * the server alike. A loan is never paid more than it can take on the day of the entry. Null when the
 * entry does not pay what it is filled in for.
 */
export function filledIn(facts: MoneySnapshot, entry: Entry, filled: Filled): Paise | null {
  const { fills, due, instead } = filled
  const { accounts, items, today } = facts
  const { kind, date, accountId: from, toAccountId: to } = entry
  const { isPerson } = sidesIn(facts)
  const taken = (amount: Paise) => cappedBy(facts, { ...entry, amount }, instead).amount
  // What is planned to pay a person back is what was said of it.
  const repaid = (amount: Paise) => (date > today ? amount : taken(amount))

  const state = accounts.find(({ account }) => account.id === fills)
  const own = state?.account.holder === "me" ? state.account : null
  if (own !== null && to !== fills) return null
  // Whoever knows what a card or any other account needs looks at that.
  if (own?.loan === null) return entry.amount
  if (instead) return paysTheSame(instead, entry, isPerson) ? taken(instead.amount) : null
  if (own !== null) return taken(paymentsOf(items, fills)[0]?.item.amount ?? 0)
  if (state !== undefined) {
    const way = changeOf({ ...entry, amount: 1 }, fills)
    return way * state.balance < 0 ? repaid(Math.abs(state.balance)) : null
  }
  const item = items.find((one) => one.item.id === fills)?.item
  if (item?.entryKind !== kind) return null
  if (item.since !== null) return isSameWay(facts, item, entry) ? repaid(item.amount) : null
  // For no date of it, whoever pays it into an account of yours pays what was planned.
  const isAnybodys = due === undefined && to !== null && !isPerson(to)
  const payer = isAnybodys ? item.accountId : from
  if (!paysTheSame({ ...item, kind }, { ...entry, accountId: payer }, isPerson)) return null
  // What is owed now is what was left after a payment that the figure had already.
  const isIn = accounts.some(
    ({ account, check }) => account.id === to && !countsAfter(check, entry),
  )
  const amount = due === undefined || isIn ? item.amount : amountDue(facts, { itemId: fills, due })
  return amount && taken(amount)
}
