import type { Rule } from "./item"

/** "every month", or "every 3 months". Null for something that happens once. */
export function everyText(rule: { repeats: Rule["repeats"]; every?: number }): string | null {
  const { repeats, every = 1 } = rule
  if (repeats === "once") return null
  return every === 1 ? `every ${repeats}` : `every ${String(every)} ${repeats}s`
}
