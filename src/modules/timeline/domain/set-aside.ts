import { addMonths, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { BillAhead } from "@/modules/money/domain"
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
const left = (bills: readonly { left: Paise }[]) => bills.reduce((sum, bill) => sum + bill.left, 0)

/** A bill with what the planned payments leave of it, and what they take from accounts that count. */
type PaidBill = BillAhead & { isHere: boolean; takenHere: Paise }

/**
 * What the payments that are planned for a card leave of its bills, oldest first. One from an account
 * that counts pays whichever bill is open on its day, and so perhaps one that another account would
 * have paid. What it is too much for that is still money for the card. One from an account that does
 * not count never pays for those that do.
 */
function afterPayments(
  bills: readonly Omit<PaidBill, "takenHere">[],
  payments: readonly PlannedMove[],
  { counts, today }: { counts: (accountId: string) => boolean; today: DateKey },
): readonly PaidBill[] {
  const all = bills.map((bill) => ({ ...bill, takenHere: 0 }))
  for (const { on, amount, item } of payments) {
    // Nobody can tell when somebody else pays what is overdue, so that is taken to be still open.
    const open = all.filter((bill) => bill.on >= on || (!bill.isHere && bill.dueDate < today))
    const isFromHere = counts(item.accountId)
    const paid = isFromHere
      ? [...open, ...all.filter(({ isHere }) => isHere)]
      : open.filter(({ isHere }) => !isHere)
    let rest = amount
    for (const bill of paid) {
      const taken = Math.min(bill.left, rest)
      bill.left -= taken
      rest -= taken
      if (isFromHere) bill.takenHere += taken
    }
  }
  return all
}

/**
 * What is owed now on the bill that is out, or on all that came after it, when an account that does
 * not count pays only that part. What is planned from accounts that count is taken off.
 */
function elsewhereOf(
  owed: Paise,
  bills: readonly (BillAhead & { isHere: boolean })[],
  after: readonly PaidBill[],
  today: DateKey,
): Pick<CardSetAside, "elsewhere"> {
  const out = bills.find(({ statementDate }) => statementDate < today)
  const theirs = after.find(({ isHere }) => !isHere)
  if (theirs === undefined) return {}
  const isOut = theirs.statementDate === out?.statementDate
  const all = isOut ? out.left : owed - (out?.left ?? 0)
  const amount = all - theirs.takenHere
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
    const after = afterPayments(bills, payments, { counts, today })

    const need = left(bills.filter(({ isHere }) => isHere))
    // This money leaves an account that counts, whoever usually pays the card.
    const paid = total(payments.filter(({ item }) => counts(item.accountId)))
    const amount = paid + left(after.filter(({ isHere }) => isHere))
    const isPaidHere =
      counts(account.card.paidFromId) ||
      known.some(({ isHere, statementDate }) => isHere && statementDate < today)
    const card = {
      ...{ cardId: account.id, amount },
      ...(isPaidHere && elsewhereOf(0 - balance, known, after, today)),
    }
    if (amount === 0 && balance >= 0) return []
    if (paid > need && amount === paid) return [{ ...card, note: "planned" }]
    if (!isPaidHere) return [{ ...card, note: "not-counted" }]
    return [{ ...card, note: isNow ? "now" : "due" }]
  })
}
