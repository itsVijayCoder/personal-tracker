"use client"

import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import type { Paise } from "@/shared/money"
import { type budgetTone, leftOfBudget } from "../domain"

/** How a budget stands, in words, as its colour alone says nothing to many. */
export function useBudgetWords() {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  return (budget: Paise, spent: Paise, tone: ReturnType<typeof budgetTone> = "plain"): string => {
    const left = leftOfBudget(budget, spent)
    if (hidden) return `${write(left)} left of or over ${write(budget)}`
    if (left < 0) return `${write(-left)} over your ${write(budget)} budget`
    return `${tone === "near" ? "Only " : ""}${write(left)} left of ${write(budget)}`
  }
}
