import type { DateKey } from "@/shared/date"
import { assumedFor } from "./assumed-payments"
import type { CardBill } from "./card-bills"
import type { Entry } from "./entry"

type Paid = Pick<Entry, "id" | "kind" | "accountId" | "toAccountId" | "date" | "paysAfter">

/** Where a transfer or a refund arrives. Null for what brings nothing to a card. */
const arrivesAt = ({ kind, accountId, toAccountId }: Paid): string | null =>
  kind === "move" ? toAccountId : kind === "back" ? accountId : null

/** What is known of the cards when an entry is stored, without the payments that it replaces. */
export interface CardFacts {
  /** Oldest first, each with what is left on it. */
  bills: readonly (CardBill & { left: number })[]
  assumed: readonly Entry[]
}

/**
 * The statement day of the newest bill that an entry is not for, as its `paysAfter`. A payment that
 * is for a bill takes the place of the one that the app assumed. So one that is stored beside it is
 * for something else, whatever becomes of either later.
 *
 * It still lowers an older bill that nobody has paid, and an entry that stays with its card keeps
 * what was known of it.
 */
export function paysAfterOf(
  entry: Paid,
  before: Paid | null,
  { bills, assumed }: CardFacts,
  /** The statement day of the bill that it pays, when somebody said so. */
  paying?: DateKey,
): DateKey | null {
  const card = arrivesAt(entry)
  if (card === null) return null
  const stays =
    paying === undefined && before?.kind === entry.kind && arrivesAt(before) === card
      ? before
      : null
  const own = bills.filter(
    ({ accountId, statementDate }) => accountId === card && statementDate < entry.date,
  )
  const isAssumed = (bill: CardBill) => assumedFor(assumed, bill).some(({ id }) => id !== entry.id)
  const unpaid = own.find((bill) => bill.left > 0 && !isAssumed(bill))
  const beside = own.findLast(
    (bill) =>
      isAssumed(bill) &&
      (paying === undefined || bill.statementDate < paying) &&
      (unpaid === undefined || bill.statementDate < unpaid.statementDate) &&
      (stays === null || stays.date <= bill.statementDate),
  )
  const kept = stays?.paysAfter ?? null
  if (beside === undefined) return kept
  return kept !== null && kept > beside.statementDate ? kept : beside.statementDate
}
