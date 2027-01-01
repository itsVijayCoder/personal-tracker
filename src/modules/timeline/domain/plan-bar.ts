import type { Paise } from "@/shared/money"
import type { SafeToSpend } from "./safe-to-spend"

export interface PlanPart {
  of: "bills" | "cards" | "cushion" | "safe"
  amount: Paise
}

export interface PlanBar {
  parts: readonly PlanPart[]
  /** The money there is to spend. */
  held: Paise
  /** By how much bills and cards alone are more than that. The parts add up to both together. */
  over: Paise
}

/**
 * What the money there is, is for: the sum of safe to spend as parts of one bar. Bills are what the
 * lowest day takes, less what comes in before it.
 */
export function planBar({ lines, lowest, setAside, cushion, amount }: SafeToSpend): PlanBar {
  const held = lines.reduce((sum, line) => (line.of === "account" ? sum + line.amount : sum), 0)
  const cards = setAside.reduce((sum, card) => sum + card.amount, 0)
  const rest = lowest.amount - cards
  return {
    parts: [
      { of: "bills", amount: held - lowest.amount },
      { of: "cards", amount: cards },
      // The first to go when there is not enough.
      { of: "cushion", amount: Math.min(cushion, Math.max(0, rest)) },
      { of: "safe", amount },
    ],
    held,
    over: Math.max(0, 0 - rest),
  }
}
