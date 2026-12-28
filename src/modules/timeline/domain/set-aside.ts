import type { Paise } from "@/shared/money"
import { billsOf, cardsIn, countedIn, owedBy, type PlannedMove } from "./movements"
import type { MoneySnapshot } from "./snapshot"
import type { Window } from "./window"

export interface CardSetAside {
  cardId: string
  amount: Paise
  /**
   * What the amount is: all that is owed `now`, the bills `due` in the window, or the payments
   * `planned` when they are larger. `not-counted` needs nothing here, as another account pays.
   */
  note: "now" | "due" | "planned" | "not-counted"
  /** What is owed besides, when an account that does not count pays that part. */
  elsewhere?: { accountId: string; amount: Paise }
}

const total = (amounts: readonly { amount: Paise }[]) =>
  amounts.reduce((sum, { amount }) => sum + amount, 0)

/** What each card needs until the end of the window. Those that owe and need nothing are named. */
export function setAsideForCards(
  snapshot: MoneySnapshot,
  planned: readonly PlannedMove[],
  { to }: Window,
): readonly CardSetAside[] {
  const counts = countedIn(snapshot)
  const { cardsPaidFrom } = snapshot.settings

  return cardsIn(snapshot).flatMap((state): CardSetAside[] => {
    const { account, balance } = state
    const { bill, rest } = owedBy(state, snapshot)
    const isHere = { bill: counts(bill.accountId), rest: counts(rest.accountId) }
    const isPaidHere = isHere.rest || (bill.amount > 0 && isHere.bill)
    const other = isHere.rest ? bill : rest
    const isShared = isPaidHere && isHere.bill !== isHere.rest && other.amount > 0
    const shared = isShared ? { elsewhere: other } : {}
    const charges = planned.filter(
      ({ item }) => item.accountId === account.id && item.entryKind !== "in",
    )
    const needs = {
      now: () => {
        const coming = total(charges.filter(({ awaited }) => !awaited))
        const later = isHere.rest ? Math.max(0, rest.amount + coming) : 0
        return isHere.bill ? bill.amount + later : later
      },
      next: () =>
        billsOf(state, snapshot, planned, to)
          .filter(({ paidFromId }) => counts(paidFromId))
          .reduce((sum, { left }) => sum + left, 0),
    }
    const need = isPaidHere ? needs[cardsPaidFrom]() : 0
    // This money leaves an account that counts, whoever usually pays the card.
    const paid = total(
      planned.filter(({ item }) => item.toAccountId === account.id && counts(item.accountId)),
    )
    const card = { cardId: account.id, amount: Math.max(need, paid), ...shared }
    if (card.amount === 0 && balance >= 0) return []
    if (paid > need) return [{ ...card, note: "planned" }]
    if (!isPaidHere) return [{ ...card, note: "not-counted" }]
    return [{ ...card, note: cardsPaidFrom === "now" ? "now" : "due" }]
  })
}
