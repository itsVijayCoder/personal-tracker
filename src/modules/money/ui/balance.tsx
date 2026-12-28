"use client"

import { Amount } from "@/components/patterns/amount"
import { usePreferences } from "@/components/preferences/preferences"
import { behaviourOf, type ListedAccount, type ListedPerson } from "../domain"

interface BalanceProps {
  account: ListedAccount
  /** Beside a name that matters more. */
  quiet?: boolean
}

/** What an account holds. What is owed has the word for it, and money below zero a minus. */
export function Balance({ account, quiet = false }: BalanceProps) {
  const { hidden } = usePreferences()
  const { balance, behaviour } = account
  const { owes } = behaviourOf(behaviour)
  // While it is hidden, only what every account of this kind would say.
  const isOwed = owes && (hidden || balance < 0)
  return (
    // With large text the word goes below the amount.
    <span className={quiet ? "whitespace-normal" : "font-medium whitespace-normal"}>
      <Amount
        value={balance}
        sign={owes ? "never" : "auto"}
        {...(quiet && { size: "small", tone: "muted" })}
      />
      {isOwed && " owed"}
    </span>
  )
}

/** What is open with somebody, and who owes it. */
export function OpenWith({ person: { balance } }: { person: ListedPerson }) {
  const { hidden } = usePreferences()
  const amount = <Amount value={balance} sign="never" size="small" tone="muted" />
  // While it is hidden, not even which way it goes.
  if (hidden) return amount
  if (balance === 0) return "nothing open"
  return (
    <>
      {balance > 0 ? "owes you" : "you owe"} {amount}
    </>
  )
}
