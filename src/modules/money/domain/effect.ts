import { invariant } from "@/shared/invariant"
import type { Paise } from "@/shared/money"
import type { Entry } from "./entry"

export interface Effect {
  accountId: string
  amount: Paise
}

/**
 * What an entry does to each account. The only place that says it.
 *
 * It is linear: the entries of one kind between the same accounts can be added up first, and the
 * effect of their sum is the sum of their effects.
 */
export function effect({
  kind,
  accountId,
  toAccountId,
  amount,
}: Pick<Entry, "kind" | "accountId" | "toAccountId" | "amount">): readonly Effect[] {
  invariant(Number.isSafeInteger(amount) && amount > 0, "an amount is whole paise above zero")
  if (kind === "move") {
    invariant(
      toAccountId !== null && toAccountId !== accountId,
      "a transfer needs two different accounts",
    )
    return [
      { accountId, amount: -amount },
      { accountId: toAccountId, amount },
    ]
  }
  invariant(toAccountId === null, "all but a transfer have one account")
  return [{ accountId, amount: kind === "out" ? -amount : amount }]
}

/** What an entry does to one account. Zero when it has nothing to do with it. */
export const changeOf = (entry: Parameters<typeof effect>[0], account: string): Paise =>
  effect(entry).reduce((sum, part) => (part.accountId === account ? sum + part.amount : sum), 0)
