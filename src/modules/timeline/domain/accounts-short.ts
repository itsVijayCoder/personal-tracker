import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { countedIn, type Movement, movementsUntil } from "./movements"
import type { AccountState, MoneySnapshot } from "./snapshot"
import { windowOf } from "./window"

/** One account that will not cover its own bills, while the others have enough. */
export interface AccountShort {
  accountId: string
  /** The first day that ends below zero, and what is missing then. */
  date: DateKey
  amount: Paise
  /** The most it will be short before the window ends. */
  toMove: Paise
  /** Where that much can come from, the account with most to spare first. */
  from: readonly { accountId: string; amount: Paise }[]
}

/** The lowest that one account gets, and the first day on which it ends below zero. */
function pathOf(
  { account, balance: start }: AccountState,
  movements: readonly Movement[],
  today: DateKey,
) {
  let balance = start
  let lowest = start
  let first = start < 0 ? { date: today, amount: -start } : null
  const own = movements.filter(({ effects }) =>
    effects.some(({ accountId }) => accountId === account.id),
  )
  own.forEach(({ on, effects }, index) => {
    for (const { accountId, amount } of effects) if (accountId === account.id) balance += amount
    if (own[index + 1]?.on === on) return
    lowest = Math.min(lowest, balance)
    if (balance < 0) first ??= { date: on, amount: -balance }
  })
  return { accountId: account.id, lowest, first }
}

/**
 * The accounts that go below zero before payday, with card bills on their due days, although the
 * others have enough. Cash that is below zero today is left out: a withdrawal was forgotten, and
 * Accounts asks about it.
 */
export function accountsShort(snapshot: MoneySnapshot): readonly AccountShort[] {
  const { today, accounts } = snapshot
  const counts = countedIn(snapshot)
  const movements = movementsUntil(snapshot, windowOf(snapshot).to)
    .filter((movement) => movement.of === "card-bill" || !movement.awaited)
    .toSorted((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0))
  const paths = accounts
    .filter(({ account }) => counts(account.id))
    .map((state) => ({ state, ...pathOf(state, movements, today) }))

  let spare = paths
    .filter(({ lowest }) => lowest > 0)
    .map(({ accountId, lowest }) => ({ accountId, amount: lowest }))
    .sort((a, b) => b.amount - a.amount)

  return paths.flatMap(({ state, accountId, lowest, first }) => {
    const { account, balance } = state
    if (first === null || (account.holder === "me" && account.cash && balance < 0)) return []
    let missing = -lowest
    const from = spare.flatMap((source) => {
      const amount = Math.min(source.amount, missing)
      missing -= amount
      return amount > 0 ? [{ accountId: source.accountId, amount }] : []
    })
    if (missing > 0) return []
    // What covers this one can cover no other.
    spare = spare.map((source) => {
      const taken = from.find((part) => part.accountId === source.accountId)?.amount ?? 0
      return { ...source, amount: source.amount - taken }
    })
    return [{ accountId, ...first, toMove: -lowest, from }]
  })
}
