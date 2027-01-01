import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { costPerUse, type Repeating, usesLately } from "../domain"

/** What is said about a date that only a person can settle, and how they say that it is done. */
export const dueWords = {
  out: { waits: "Not paid yet", yes: "It is paid" },
  in: { waits: "Not in yet", yes: "It came in" },
  move: { waits: "Not moved yet", yes: "It is done" },
} as const

export const waitsText = ({ next: { item } }: Repeating): string => dueWords[item.entryKind].waits

/** "once", or "3 times". */
export const timesText = (count: number): string =>
  count === 1 ? "once" : `${String(count)} times`

/**
 * How often a subscription was used and what that makes of its price: "9 times", "about ₹167 each
 * time". Null for one that is not counted, or not for long enough to say anything.
 */
export function usedLately(
  { item, details }: Pick<Repeating, "item" | "details">,
  today: DateKey,
  write: (amount: Paise) => string,
): { times: number; cost: string | null } | null {
  const times = details.tracksUse ? usesLately(details.uses, today) : null
  if (times === null) return null
  const cost = costPerUse(item, times)
  return { times, cost: cost === null ? null : `about ${write(cost)} each time` }
}
