import { addDays, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { countedIn, type Movement, movementsUntil } from "./movements"
import type { MoneySnapshot } from "./snapshot"

export interface DayProjection {
  date: DateKey
  /** What the accounts that count hold together at the end of the day. */
  balance: Paise
  /** The same if the money that is waited for had arrived: the lighter line. */
  withAwaited: Paise
  movements: readonly Movement[]
}

/** So many days lie on the horizon after today. */
export const daysOnHorizon = 30

/** The horizon: today and the days after it, with card bills on their due days. */
export function project(snapshot: MoneySnapshot, days = daysOnHorizon): readonly DayProjection[] {
  const { today, accounts } = snapshot
  const counts = countedIn(snapshot)
  const byDay = Map.groupBy(movementsUntil(snapshot, addDays(today, days)), ({ on }) => on)

  let balance = accounts.reduce(
    (sum, { account, balance }) => (counts(account.id) ? sum + balance : sum),
    0,
  )
  let awaited = 0
  return Array.from({ length: days + 1 }, (_, day) => {
    const date = addDays(today, day)
    const movements = byDay.get(date) ?? []
    for (const movement of movements) {
      const change = movement.effects
        .filter(({ accountId }) => counts(accountId))
        .reduce((sum, { amount }) => sum + amount, 0)
      if (movement.of === "item" && movement.awaited) awaited += change
      else balance += change
    }
    return { date, balance, withAwaited: balance + awaited, movements }
  })
}
