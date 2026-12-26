"use client"

import { usePreferences } from "@/components/preferences/preferences"
import { formatAmount, type Paise } from "@/shared/money"

/** Writes an amount inside a sentence, hidden where `Amount` hides it. */
export function useWriteAmount(): (amount: Paise) => string {
  const { hidden, sign, grouping } = usePreferences()
  return (amount) => (hidden ? `${sign}••••` : formatAmount(amount, { sign, grouping }))
}
