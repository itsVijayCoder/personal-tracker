import type { DateKey } from "@/shared/date"
import type { Rule } from "./item"
import { fallsOn } from "./occurrences"

/** How often something comes again, as somebody chooses it. */
export interface Repeat {
  unit: "week" | "month" | "year"
  every: number
}

/** The rule for something that comes next on a day. A day that was meant, like the 31st, stays. */
export function ruleFor(repeat: Repeat | null, startsOn: DateKey, before?: Rule): Rule {
  if (repeat === null) return { repeats: "once" }
  const { unit: repeats, every } = repeat
  if (repeats === "week") return { repeats, every }
  const meant = before !== undefined && "day" in before ? before.day : undefined
  const isMeant = meant !== undefined && fallsOn(meant, startsOn)
  return { repeats, every, day: isMeant ? meant : Number(startsOn.slice(-2)) }
}

export const repeatOf = (rule: Rule): Repeat | null =>
  rule.repeats === "once" ? null : { unit: rule.repeats, every: rule.every }

/** "every month", or "every 3 months". Null for something that happens once. */
export function everyText(rule: { repeats: Rule["repeats"]; every?: number }): string | null {
  const { repeats, every = 1 } = rule
  if (repeats === "once") return null
  return every === 1 ? `every ${repeats}` : `every ${String(every)} ${repeats}s`
}
