"use client"

import { useChange } from "@/client/use-change"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { type FromGoal, type GoalsQuestion, type ListedGoal, moneyContracts } from "../domain"
import { withGoal, withGoalsHeld, withoutGoal } from "./previews"
import { useListChange } from "./use-list-changes"

export const useSaveGoal = () =>
  useListChange(moneyContracts.saveGoal, withGoal, (_, { version }) =>
    version === 0 ? "Goal added" : "Goal saved",
  )

/** While the goals hold more than there is, nobody knows how much of it is free again. */
export function useEndGoal({ name, holds }: ListedGoal, isUnsure: boolean) {
  const write = useWriteAmount()
  return useListChange(moneyContracts.endGoal, withoutGoal, ({ deleted }) => {
    const free = holds > 0 && !isUnsure ? `. ${write(holds)} is free again` : ""
    return `${name} ${deleted ? "deleted" : "ended"}${free}`
  })
}

/** What it holds by then is for the server to say. */
export const useReopenGoal = (name: string) =>
  useListChange(
    moneyContracts.reopenGoal,
    (lists) => lists,
    () => `${name} is open again`,
  )

export function useHoldInGoal(name: string) {
  const write = useWriteAmount()
  return useListChange(moneyContracts.correctGoals, withGoalsHeld, (_, { goals: [goal] }) =>
    goal === undefined ? "Goals saved" : `${name} holds ${write(goal.now)} now`,
  )
}

/** Takes from goals what they hold and is not there. */
export function useTakeFromGoals() {
  const take = useListChange(moneyContracts.correctGoals, withGoalsHeld, () => "Goals saved")
  return ({ over, goals }: GoalsQuestion, from: readonly FromGoal[]) => {
    take({
      over,
      goals: from.flatMap(({ goalId, amount }) => {
        const was = goals.find(({ id }) => id === goalId)?.holds
        return was === undefined ? [] : [{ goalId, was, now: was - amount }]
      }),
    })
  }
}

/** Moves money for a goal, in one tap. The figures are read again with the answer. */
export function useSaveTowards(name: string) {
  const write = useWriteAmount()
  return useChange(moneyContracts.saveEntry, {
    update: () => undefined,
    message: ({ reopened }, { amount }) =>
      [
        `${write(amount)} saved towards ${name}`,
        ...reopened.map((one) => `${one} is open again`),
      ].join(". "),
  }).mutate
}
