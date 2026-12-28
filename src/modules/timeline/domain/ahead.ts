import { isCounted } from "@/modules/money/domain"
import { horizonSky } from "./horizon-sky"
import { type DayProjection, project } from "./project"
import { type SafeToSpend, safeToSpend } from "./safe-to-spend"
import type { MoneySnapshot } from "./snapshot"

/** A day on the horizon. */
export interface DayAhead extends DayProjection {
  /** How warm the sky is while this day is chosen, from 0 for clear to 1. */
  sky: number
}

/** All the figures of Home, worked out together, so that no two of them can disagree. */
export interface Ahead {
  safe: SafeToSpend
  /** How warm the sky is at rest. */
  sky: number
  /** Today and the thirty days after it. */
  days: readonly DayAhead[]
}

/** Without an open account to spend from there is no figure, and ₹0 would be a wrong one. */
export const isKnown = ({ accounts }: MoneySnapshot): boolean =>
  accounts.some(({ account, closed }) => !closed && isCounted(account))

export function ahead(snapshot: MoneySnapshot): Ahead {
  const safe = safeToSpend(snapshot)
  return {
    safe,
    sky: horizonSky(snapshot, { safe: safe.raw }),
    days: project(snapshot).map((day) => ({
      ...day,
      sky: horizonSky(snapshot, { balance: day.balance }),
    })),
  }
}
