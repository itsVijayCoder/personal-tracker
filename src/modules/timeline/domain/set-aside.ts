import { addMonths, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { BillAhead } from "@/modules/money/domain"
import { billsOf, cardsIn, countedIn, payOn, type PlannedMove } from "./movements"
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
const left = (bills: readonly { left: Paise }[]) => bills.reduce((sum, bill) => sum + bill.left, 0)

type CardBill = BillAhead & { isHere: boolean }

/**
 * What planned payments from accounts that count pay of bills that another account would have paid,
 * and how much of that is on the first of those. One from an account that does not count never pays
 * for those that do.
 */
function paidForOthers(
  bills: readonly CardBill[],
  payments: readonly PlannedMove[],
  counts: (accountId: string) => boolean,
) {
  const all = bills.map((bill) => ({ ...bill }))
  const others = all.filter(({ isHere }) => !isHere)
  const paid = { first: 0, all: 0 }
  for (const payment of payments) {
    const isFromHere = counts(payment.item.accountId)
    const before = { first: left(others.slice(0, 1)), all: left(others) }
    payOn(all, payment, ({ isHere }) => isFromHere || !isHere)
    if (!isFromHere) continue
    paid.first += before.first - left(others.slice(0, 1))
    paid.all += before.all - left(others)
  }
  return paid
}

/**
 * What is owed now on the bill that is out, or on all that came after it, when an account that does
 * not count pays only that part. What is planned from accounts that count is taken off.
 */
function elsewhereOf(
  owed: Paise,
  bills: readonly CardBill[],
  { paid, today }: { paid: Paise; today: DateKey },
): Pick<CardSetAside, "elsewhere"> {
  const out = bills.find(({ statementDate }) => statementDate < today)
  // What is owed since is on the first bill of its payer.
  const theirs = bills.find(({ isHere }) => !isHere)
  if (theirs === undefined) return {}
  const amount = (theirs === out ? out.left : owed - (out?.left ?? 0)) - paid
  return amount > 0 ? { elsewhere: { accountId: theirs.paidFromId, amount } } : {}
}

/** What each card needs until the end of the window. Those that owe and need nothing are named. */
export function setAsideForCards(
  snapshot: MoneySnapshot,
  planned: readonly PlannedMove[],
  { to }: Window,
): readonly CardSetAside[] {
  const { today, settings } = snapshot
  const counts = countedIn(snapshot)
  const isNow = settings.cardsPaidFrom === "now"

  return cardsIn(snapshot).flatMap((state): CardSetAside[] => {
    const { account, balance } = state
    // Whatever is on the card by the end of the window is due within three months of it.
    const known = billsOf(state, snapshot, planned, addMonths(to, 3)).map((bill) => {
      return { ...bill, isHere: counts(bill.paidFromId) }
    })
    const payments = planned.filter(({ item }) => item.toAccountId === account.id)
    const forOthers = paidForOthers(known, payments, counts)

    const need = left(known.filter(({ isHere, on }) => isHere && (isNow || on <= to)))
    // This money leaves an account that counts, whoever usually pays the card.
    const paid = total(payments.filter(({ item }) => counts(item.accountId)))
    // The rest of it is for what is needed here, also when it is late for that.
    const amount = Math.max(paid, need + forOthers.all)
    const isPaidHere =
      counts(account.card.paidFromId) ||
      known.some(({ isHere, statementDate }) => isHere && statementDate < today)
    const card = {
      ...{ cardId: account.id, amount },
      ...(isPaidHere && elsewhereOf(0 - balance, known, { paid: forOthers.first, today })),
    }
    if (amount === 0 && balance >= 0) return []
    if (paid > need && amount === paid) return [{ ...card, note: "planned" }]
    if (!isPaidHere) return [{ ...card, note: "not-counted" }]
    return [{ ...card, note: isNow ? "now" : "due" }]
  })
}
