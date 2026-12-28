import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Item, ItemState } from "./item"
import type { MoneySnapshot } from "./snapshot"

const monthsInYear = 12
const weeksInYear = 52

/** What an item costs or brings in a month. Something that happens once has no price in a month. */
export function monthlyPrice({ amount, rule }: Pick<Item, "amount" | "rule">): Paise {
  if (rule.repeats === "once") return 0
  const timesInYear = { week: weeksInYear, month: monthsInYear, year: 1 }[rule.repeats] / rule.every
  return Math.round((amount * timesInYear) / monthsInYear)
}

const monthlyBills = (items: readonly ItemState[], today: DateKey): Paise =>
  items
    .filter(
      ({ item }) => item.entryKind === "out" && (item.endsOn === null || item.endsOn >= today),
    )
    .reduce((sum, { item }) => sum + monthlyPrice(item), 0)

const clamp = (part: number) => Math.min(1, Math.max(0, part))

/**
 * How warm the sky is, from 0 for clear to 1: at rest by the safe figure before it is cut off at
 * zero, on a day by its balance.
 */
export function horizonSky(
  { settings, items, today }: MoneySnapshot,
  shown: { safe: Paise } | { balance: Paise },
): number {
  const cushion = settings.cushion || monthlyBills(items, today) / 10
  // Nothing to measure by. Below zero is short all the same.
  if (cushion === 0) return ("safe" in shown ? shown.safe : shown.balance) < 0 ? 1 : 0
  return "safe" in shown
    ? 1 - clamp(shown.safe / (cushion / 2))
    : 1 - clamp((shown.balance / cushion - 1.75) / 1.5)
}
