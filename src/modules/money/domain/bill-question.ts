import { addMonths, type DateKey } from "@/shared/date"
import type { BillDays } from "./bill-days"
import { type CardBill, cardBills } from "./card-bills"
import { billOn, type CardFacts, placeOf } from "./card-facts"
import type { Entry } from "./entry"

/** A bill that a transfer to its card may pay. */
export interface BillAsked {
  bill: CardBill
  /** The app took it as paid already, so nothing is stored before somebody says. */
  mustAnswer: boolean
}

const isPaidTo = ({ kind, toAccountId }: Entry, cardId: string) =>
  kind === "move" && toAccountId === cardId

/** The bill in whose time a transfer reaches its card. */
export const billOfDay = <Bill extends BillDays>(
  bills: readonly Bill[],
  entry: Entry,
  facts: CardFacts,
): Bill | undefined =>
  isPaidTo(entry, facts.accountId) ? billOn(bills, placeOf(entry, facts).date) : undefined

/**
 * The bills that somebody is asked about when a transfer to a card is typed, one after the other.
 * `facts` are without the transfer. While the older bill is taken as paid it always comes first, as
 * nobody can tell from the amount that a late payment is for the newer one.
 */
export function billsAsked(facts: CardFacts, entry: Entry, today: DateKey): readonly BillAsked[] {
  if (!isPaidTo(entry, facts.accountId) || entry.date > today) return []
  const bills = cardBills(facts, today)
  const own = billOfDay(bills, entry, facts)
  if (own === undefined) return []
  return bills
    .filter(({ statementDate, taken }) =>
      statementDate === own.statementDate
        ? taken > 0 || own.left > 0
        : taken > 0 && statementDate < own.statementDate,
    )
    .map((bill) => ({ bill, mustAnswer: bill.taken > 0 }))
}

/**
 * Whether only a person can say what a planned transfer to a card pays, as the bill of its day, or
 * the one before, was taken as paid. One that was due by the due day of its bill is the payment.
 */
export function isDoubtful(facts: CardFacts, entry: Entry, today: DateKey): boolean {
  const own = billOfDay(facts.bills, entry, facts)
  return billsAsked(facts, entry, today).some(
    ({ bill, mustAnswer }) =>
      mustAnswer && !(bill.statementDate === own?.statementDate && entry.date <= bill.dueDate),
  )
}

/**
 * Whether the job leaves a planned transfer to a card to a person. It goes by the bills of the
 * morning after it, as if it had run then, also when it runs days later and another statement is out.
 */
export function isLeftOpen(facts: CardFacts, entry: Entry, today: DateKey): boolean {
  if (!isPaidTo(entry, facts.accountId)) return false
  if (isDoubtful(facts, entry, today)) return true
  const [oldest] = facts.bills
  const newest = facts.bills.at(-1)
  // These two were the last ones on that morning already.
  if (!oldest || !newest || entry.date >= newest.statementDate) return false
  let ago = 1
  while (addMonths(oldest.statementDate, 1 - ago) > entry.date) ago++
  const before = addMonths(oldest.statementDate, -ago)
  return facts.tookBefore.some((day) => day > before && day < entry.date)
}

/**
 * Whether what was said of a transfer still holds once it is changed: it goes to the same card, in
 * the time of the same bill.
 */
export const keepsAnswer = (facts: CardFacts, before: Entry, after: Entry): boolean =>
  isPaidTo(before, facts.accountId) &&
  isPaidTo(after, facts.accountId) &&
  billOfDay(facts.bills, before, facts) === billOfDay(facts.bills, after, facts)

/** What is stored of the answers about a transfer to a card. */
export interface BillAnswered {
  notForBill: boolean
  /** The older bill, by its statement day: it had not gone out by then after all. */
  reopens: DateKey | null
}

/**
 * What somebody said of a transfer: `paysBill` is the bill that it pays, null for none, and undefined
 * when they said nothing. What was said before holds while the transfer stays with its card and in
 * the time of its bill. `facts` are without the entries `before`, whose place it takes. "unsaid" when
 * somebody has to say it first, and "elsewhere" for a bill that a transfer of that day cannot pay.
 */
export function billAnswered(
  facts: CardFacts,
  { before, after }: { before: readonly Entry[]; after: Entry },
  paysBill: DateKey | null | undefined,
  today: DateKey,
): BillAnswered | "unsaid" | "elsewhere" {
  const said = (notForBill: boolean, reopens: DateKey | null = null) => ({ notForBill, reopens })
  if (!isPaidTo(after, facts.accountId)) return said(false)
  if (paysBill === undefined) {
    const kept = before.find((entry) => keepsAnswer(facts, entry, after))
    if (kept !== undefined) return said(kept.notForBill)
    return billsAsked(facts, after, today).some(({ mustAnswer }) => mustAnswer)
      ? "unsaid"
      : said(false)
  }
  if (paysBill === null) return said(true)
  const own = billOfDay(facts.bills, after, facts)
  const isThere = facts.bills.some(({ statementDate }) => statementDate === paysBill)
  if (own === undefined || !isThere || paysBill > own.statementDate) return "elsewhere"
  return said(false, paysBill === own.statementDate ? null : paysBill)
}
