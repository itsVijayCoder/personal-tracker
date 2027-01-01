"use client"

import { ChoiceList } from "@/components/patterns/choice-list"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import type { MoneyLists } from "@/modules/money/domain"
import type { Draft } from "../../domain"

/** "No" is said where nothing is chosen, as for what repeats. */
export const nameOfGoal = ({ goalId }: Draft, { goals }: Pick<MoneyLists, "goals">): string =>
  goals.find(({ id }) => id === goalId)?.name ?? "No"

interface GoalChoiceProps {
  goals: MoneyLists["goals"]
  /** They hold more than there is, so each says no more than it holds at most. */
  isUnsure: boolean
  value: string | null
  /** They could not be read again, so what they hold is not said. */
  isOld: boolean
  onPick: (id: string | null) => void
}

/** Which goal the money is for that goes into the savings, or comes out of them. */
export function GoalChoice({ goals, isUnsure, value, isOld, onPick }: GoalChoiceProps) {
  const write = useWriteAmount()
  return (
    <ChoiceList
      label="Goal"
      value={value ?? "none"}
      onChange={(id) => {
        onPick(id === "none" ? null : id)
      }}
      options={[
        {
          value: "none",
          label: "No goal",
          note: "Part of your savings, but of no goal",
        },
        ...goals.map(({ id, name, holds, target, ended }) => ({
          value: id,
          label: name,
          note: ended
            ? "Ended"
            : isOld
              ? ""
              : `${isUnsure ? "At most " : ""}${write(holds)} of ${write(target)}`,
        })),
      ]}
    />
  )
}
