import type { IconName } from "@/components/patterns/icon"
import type { EntryKind } from "@/modules/money/domain"

/** The kinds of the money screen, as the buttons that open it show them. */
export const kinds = [
  { value: "out", label: "Expense", icon: "minus" },
  { value: "in", label: "Income", icon: "plus" },
  { value: "move", label: "Transfer", icon: "swap" },
] as const satisfies readonly { value: EntryKind; label: string; icon: IconName }[]
