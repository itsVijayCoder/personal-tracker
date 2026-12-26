"use client"

import { usePreferences } from "@/components/preferences/preferences"
import { Input } from "@/components/ui/input"
import { formatAmount, type Paise } from "@/shared/money"

interface AmountInputProps {
  /** What was typed, or undefined while it is still as it was. */
  typed: string | undefined
  /** What is stored. Null when nothing is. */
  stored?: Paise | null
  onType: (typed: string) => void
  /** What an empty field means. Without it, an example. */
  placeholder?: string
}

/**
 * An amount in a form. While amounts are hidden, a stored one is not written here either. It stays
 * as it is until something is typed.
 */
export function AmountInput({ typed, stored = null, onType, placeholder }: AmountInputProps) {
  const { hidden, sign, grouping } = usePreferences()
  const isHidden = hidden && typed === undefined && stored !== null
  const shown = stored === null || hidden ? "" : formatAmount(stored, { sign: "", grouping })
  return (
    <Input
      inputMode="decimal"
      autoComplete="off"
      placeholder={isHidden ? `${sign}•••• is hidden` : (placeholder ?? `${sign}0`)}
      value={typed ?? shown}
      onValueChange={onType}
    />
  )
}
