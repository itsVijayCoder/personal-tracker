"use client"

import { usePreferences } from "@/components/preferences/preferences"
import { formatAmount, type Paise } from "@/shared/money"

/**
 * Writes an amount inside a sentence, hidden where `Amount` hides it. A change that was sent before
 * they were hidden names its amount after it, so that is looked at each time.
 */
export function useWriteAmount(): (amount: Paise) => string {
  const { hidden, sign, grouping } = usePreferences()
  return (amount) =>
    hidden || usePreferences.getState().hidden
      ? `${sign}••••`
      : formatAmount(amount, { sign, grouping })
}
