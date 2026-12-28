import { addMonths, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { BillAhead } from "@/modules/money/domain"
import { billsOf, cardsIn, countedIn, openOn, payBills, type PlannedMove } from "./movements"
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
 * What the payments that are planned for a card leave of its bills, oldest first. One from an account
 * that counts pays whichever bill is open on its day, and so perhaps one that another account would
 * have paid. What is over may be the late payment of a bill that was due before. One from an account
 * that does not count never pays for those that do.
 */
function afterPayments(
  bills: readonly CardBill[],
  payments: readonly PlannedMove[],
  counts: (accountId: string) => boolean,
) {
  const all = bills.map((bill) => ({ ...bill }))
  const [here, theirs] = [all.filter(({ isHere }) => isHere), all.filter(({ isHere }) => !isHere)]
  let paidOfTheirs = 0
  for (const { on, amount, item } of payments) {
    if (!counts(item.accountId)) {
      payBills(openOn(theirs, on), amount)
      continue
    }
    const before = theirs[0]?.left ?? 0
    payBills(here, payBills(openOn(all, on), amount))
    paidOfTheirs += before - (theirs[0]?.left ?? 0)
  }
  return { left: left(here), paidOfTheirs }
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
    const bills = known.filter(({ isHere, on }) => isNow || !isHere || on <= to)
    const payments = planned.filter(({ item }) => item.toAccountId === account.id)
    const after = afterPayments(bills, payments, counts)

    const need = left(bills.filter(({ isHere }) => isHere))
    // This money leaves an account that counts, whoever usually pays the card.
    const paid = total(payments.filter(({ item }) => counts(item.accountId)))
    const amount = paid + after.left
    const isPaidHere =
      counts(account.card.paidFromId) ||
      known.some(({ isHere, statementDate }) => isHere && statementDate < today)
    const card = {
      ...{ cardId: account.id, amount },
      ...(isPaidHere && elsewhereOf(0 - balance, known, { paid: after.paidOfTheirs, today })),
    }
    if (amount === 0 && balance >= 0) return []
    if (paid > need && amount === paid) return [{ ...card, note: "planned" }]
    if (!isPaidHere) return [{ ...card, note: "not-counted" }]
    return [{ ...card, note: isNow ? "now" : "due" }]
  })
}
