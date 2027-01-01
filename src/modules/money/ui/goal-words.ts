"use client"

import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { leftToSave, type ListedGoal, monthsToGoal } from "../domain"

/** "16 months" */
export const monthsText = (months: number) => `${months} ${months === 1 ? "month" : "months"}`

/** Says why a goal holds nothing. Not while amounts are hidden, as it tells which way they went. */
export function useShortWords() {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  return ({ short }: ListedGoal): string | null =>
    short === 0 || hidden ? null : `${write(short)} more was spent on this than you had put by.`
}

/**
 * How far a goal is, in words. While the goals hold more than there is, nobody knows which one holds
 * less, so each says no more than it holds at most.
 */
export function useGoalWords(isUnsure: boolean) {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  return (goal: ListedGoal): string => {
    const { ended, holds, target, monthly } = goal
    if (ended) return "Ended"
    if (isUnsure) return `At most ${write(holds)} of ${write(target)}`
    if (holds >= target) return "Reached"
    const months = monthsToGoal(goal)
    if (monthly === null || months === null) return `${write(leftToSave(goal))} left to save`
    return hidden
      ? `${write(monthly)} a month`
      : `${write(monthly)} a month gets there in ${monthsText(months)}`
  }
}
