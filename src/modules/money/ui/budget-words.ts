"use client"

import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import type { Paise } from "@/shared/money"
import { type budgetTone, leftOfBudget } from "../domain"

type Tone = ReturnType<typeof budgetTone>

interface Known {
  tone?: Tone
  /** Whether the month was seen from its first day. Else at least so much was spent. */
  isWhole: boolean
}

/** How a budget stands, in words, as its colour alone says nothing to many. */
export function useBudgetWords() {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  return (budget: Paise, spent: Paise, { tone = "plain", isWhole }: Known): string => {
    const left = leftOfBudget(budget, spent)
    if (hidden) return `${write(left)} left of or over ${write(budget)}`
    if (left < 0) return `${overText(write(-left), isWhole)} your ${write(budget)} budget`
    const text = `${write(left)} left of ${write(budget)}`
    if (tone === "near") return `Only ${text}${isWhole ? "" : " at most"}`
    return isWhole ? text : `At most ${text}`
  }
}

const overText = (amount: string, isWhole: boolean) => `${isWhole ? "" : "At least "}${amount} over`

/**
 * What the colour of a budget says, where its two amounts stand beside it. Null while there is
 * nothing to say.
 */
export function useBudgetWarning() {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  return (budget: Paise, spent: Paise, { tone, isWhole }: Known): string | null => {
    if (hidden || tone === "plain") return null
    return tone === "near"
      ? "Nearly used up"
      : overText(write(-leftOfBudget(budget, spent)), isWhole)
  }
}

/** What a budget that is being typed would leave. */
export function useBudgetLeft() {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  return (budget: Paise, spent: Paise, isWhole: boolean): string => {
    if (hidden) return "What is left of it is hidden."
    const left = leftOfBudget(budget, spent)
    if (left < 0) return `${overText(write(-left), isWhole)} this month`
    return `${isWhole ? "" : "At most "}${write(left)} left this month`
  }
}
