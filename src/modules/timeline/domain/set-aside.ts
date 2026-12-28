import { addMonths } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { billsOf, cardsIn, countedIn, type PlannedMove } from "./movements"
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
  /** What is owed now besides, and left to an account that does not count. */
  elsewhere?: { accountId: string; amount: Paise }
}

const total = (amounts: readonly { amount: Paise }[]) =>
  amounts.reduce((sum, { amount }) => sum + amount, 0)

/**
 * What each card takes from the accounts that count: what they are planned to pay it until the end of
 * the window, and what leaves them for its bills besides. That is what the horizon shows leaving, but
 * for what somebody else is planned to pay, as it helps only once it is there. Cards that owe and
 * need nothing are named.
 */
export function setAsideForCards(
  snapshot: MoneySnapshot,
  planned: readonly PlannedMove[],
  { to }: Window,
): readonly CardSetAside[] {
  const counts = countedIn(snapshot)
  const isNow = snapshot.settings.cardsPaidFrom === "now"

  return cardsIn(snapshot).flatMap(({ account, balance }): CardSetAside[] => {
    // Whatever is on the card by the end of the window is due within three months of it.
    const days = { until: addMonths(to, 3), relyOnOthers: false }
    const billsWith = (some: readonly PlannedMove[]) => {
      const bills = billsOf(account, snapshot, some, days)
      return Map.groupBy(bills, ({ paidFromId }) => (counts(paidFromId) ? "here" : "elsewhere"))
    }
    const isPayment = ({ item }: PlannedMove) => item.toAccountId === account.id
    const payments = planned.filter((move) => isPayment(move) && counts(move.item.accountId))
    const paid = total(payments)
    const besides = (bills: ReturnType<typeof billsWith>) =>
      total((bills.get("here") ?? []).filter(({ on }) => isNow || on <= to))

    const all = billsWith(planned)
    const amount = paid + besides(all)
    if (amount === 0 && balance >= 0) return []
    const unpaid = () =>
      paid === 0 ? all : billsWith(planned.filter((move) => !payments.includes(move)))
    const bills = snapshot.cards.find(({ accountId }) => accountId === account.id)?.bills ?? []
    const isAllHere = [account.card, ...bills].every(({ paidFromId }) => counts(paidFromId))
    const isPaidHere = counts(account.card.paidFromId) || unpaid().has("here")
    // Nothing that is still to be bought is owed now.
    const [theirs] = isPaidHere && !isAllHere ? (billsWith(payments).get("elsewhere") ?? []) : []
    const card = {
      ...{ cardId: account.id, amount },
      ...(theirs && { elsewhere: { accountId: theirs.paidFromId, amount: theirs.amount } }),
    }
    if (amount === paid && paid > besides(unpaid())) return [{ ...card, note: "planned" }]
    if (!isPaidHere) return [{ ...card, note: "not-counted" }]
    return [{ ...card, note: isNow ? "now" : "due" }]
  })
}
