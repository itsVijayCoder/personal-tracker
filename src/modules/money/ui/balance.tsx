"use client"

import { Amount } from "@/components/patterns/amount"
import { usePreferences } from "@/components/preferences/preferences"
import { behaviourOf, type ListedAccount } from "../domain"

/** What an account holds. What is owed has the word for it, and never a minus. */
export function Balance({ account }: { account: ListedAccount }) {
  const { hidden } = usePreferences()
  const { balance, behaviour } = account
  // While it is hidden, only what every account of this kind would say.
  const isOwed = hidden ? behaviourOf(behaviour).owes : balance < 0
  return (
    // With large text the word goes below the amount.
    <span className="font-medium whitespace-normal">
      <Amount value={balance} sign="never" />
      {isOwed && " owed"}
    </span>
  )
}
