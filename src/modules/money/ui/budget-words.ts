"use client"

import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import type { Paise } from "@/shared/money"
import { type budgetTone, leftOfBudget } from "../domain"

type Tone = ReturnType<typeof budgetTone>

/** How a budget stands, in words, as its colour alone says nothing to many. */
export function useBudgetWords() {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  return (budget: Paise, spent: Paise, tone: Tone = "plain"): string => {
    const left = leftOfBudget(budget, spent)
    if (hidden) return `${write(left)} left of or over ${write(budget)}`
    if (left < 0) return `${write(-left)} over your ${write(budget)} budget`
    return `${tone === "near" ? "Only " : ""}${write(left)} left of ${write(budget)}`
  }
}

/**
 * What the colour of a budget says, where its two amounts stand beside it. Null while there is
 * nothing to say.
 */
export function useBudgetWarning() {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  return (budget: Paise, spent: Paise, tone: Tone): string | null => {
    if (hidden || tone === "plain") return null
    return tone === "near" ? "Nearly used up" : `${write(-leftOfBudget(budget, spent))} over`
  }
}

/** What a budget that is being typed would leave, and what is known of the month. */
export function useBudgetLeft() {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  return (budget: Paise, spent: Paise, known: string): string => {
    if (hidden) return "What is left of it is hidden."
    const left = leftOfBudget(budget, spent)
    return `${write(Math.abs(left))} ${left < 0 ? "over" : "left"} this month${known}`
  }
}
