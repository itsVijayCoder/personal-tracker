import type { MoneySnapshot } from "@/modules/timeline/domain"
import type { Paise } from "@/shared/money"
import { behaviourOf, type ListedAccount } from "../domain"
import { cardNote } from "./card-bill"

/** What an account means for its owner, beside its amount. Null while nobody knows. */
export function accountNote(
  account: ListedAccount,
  snapshot: MoneySnapshot | null,
  write: (amount: Paise) => string,
): string | null {
  const { behaviour, card, closed, counts, loan, payment } = account
  if (closed) return "Closed"
  if (card !== null) return cardNote(account, snapshot, write)
  const { mayCount, owes } = behaviourOf(behaviour)
  if (mayCount) return `${counts ? "Counted" : "Not counted"} in safe to spend`
  if (!owes) return "Never counted as safe to spend"
  const rate = loan?.rateBps == null ? "" : ` at ${loan.rateBps / 100}%`
  return payment === null ? "No monthly payment" : `${write(payment.amount)} a month${rate}`
}
