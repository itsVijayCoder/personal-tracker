import { addDays, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { CardAccount } from "./account"
import { isDoubtful } from "./bill-question"
import { type CardBill, cardBills, withNextBill, withoutOldDays } from "./card-bills"
import { billOn, type CardFacts, reopened, withChange } from "./card-facts"
import type { Entry } from "./entry"

/** What leaves for one bill of a card, once all that is planned for the card has happened. */
export interface BillAhead {
  statementDate: DateKey
  dueDate: DateKey
  /** The day it leaves: today, when it is overdue. */
  on: DateKey
  amount: Paise
  /** The account that it leaves. */
  paidFromId: string
}

/** Something that is planned for a card, as the entry that it will be. */
export interface PlannedEntry {
  entry: Entry
  /** Somebody said that it has not happened yet, so time does not settle it. */
  waits: boolean
}

interface Ahead {
  today: DateKey
  until: DateKey
  /** Whether an account is part of safe to spend. */
  counts: (accountId: string) => boolean
  /** Whether money may be counted on that an account outside of safe to spend is planned to pay. */
  relyOnOthers: boolean
}

const total = (parts: readonly { amount: Paise }[]) =>
  parts.reduce((sum, { amount }) => sum + amount, 0)

/** Takes the oldest off first, until no more than this is left. */
function lowerTo(parts: readonly BillAhead[], most: Paise): readonly BillAhead[] {
  let over = total(parts) - Math.max(0, most)
  return parts.flatMap((part) => {
    const taken = Math.max(0, Math.min(part.amount, over))
    over -= taken
    return part.amount === taken ? [] : [{ ...part, amount: part.amount - taken }]
  })
}

const last = (facts: CardFacts, day: DateKey): CardBill | undefined =>
  cardBills(facts, day).find(({ statementDate }) => {
    return statementDate === facts.bills.at(-1)?.statementDate
  })

/** Whether somebody is asked for the rest of a bill, so that time does not settle it. */
const isWaiting = ({ paid, reopened }: CardBill) => paid > 0 || reopened

/** Whether time settles a planned payment. The scheduled job asks the same on the next morning. */
function isMade(account: CardAccount, facts: CardFacts, { entry, waits }: PlannedEntry): boolean {
  if (waits) return false
  const isOver = facts.bills.at(-1)?.endsOn === entry.date
  const then = isOver ? withNextBill(account, facts, entry.date) : facts
  return !isDoubtful(then, entry, addDays(entry.date, 1))
}

/** A card on a day to come. */
interface CardThen {
  facts: CardFacts
  /** No payment before was one of which only a person can say whether it was made. */
  isSure: boolean
}

/** A card once something planned for it has happened on its day. */
function afterPlanned(
  account: CardAccount,
  { facts, isSure }: CardThen,
  planned: PlannedEntry,
  { counts, relyOnOthers }: Ahead,
): CardThen {
  const { entry } = planned
  const { accountId, toAccountId, date } = entry
  const withIt = (change: Partial<Entry> = {}) =>
    withChange(facts, { after: { ...entry, ...change } }, date)
  if (toAccountId !== account.id) return { facts: withIt(), isSure }

  const willBeMade = isMade(account, facts, planned)
  const own = billOn(facts.bills, date)
  // Whoever is asked about it may say that it pays a part of a bill that somebody else has still to
  // pay. The rest of that waits then, which is the least that any answer leaves. So it counts as said.
  const isTheirs = own !== undefined && !counts(own.paidFromId)
  const mayPay = willBeMade || (isTheirs && date <= own.dueDate)
  if (counts(accountId)) {
    // What becomes of a payment after one that waits for an answer depends on that answer.
    if (mayPay && (isSure || isTheirs)) return { facts: withIt(), isSure: isSure && willBeMade }
    // It leaves, but no bill is paid by it before somebody says so. The card owes less by it.
    const less = { kind: "back", accountId: account.id, toAccountId: null } as const
    return { facts: withIt(less), isSure: false }
  }
  if (!mayPay || own === undefined) return { facts, isSure }
  if (willBeMade && isSure && relyOnOthers) return { facts: withIt(), isSure }
  // Nobody counts on it for a bill of the accounts that count. Of one that is no matter of theirs it
  // pays a part, and the rest waits from then on, as time does not settle what is paid by hand. Then
  // nobody counts on more for it either.
  if (!isTheirs) return { facts, isSure }
  const then = last(facts, date)
  const pays = isSure && then !== undefined && !isWaiting(then)
  const amount = pays ? Math.min(entry.amount, then.left) : 0
  return { facts: amount > 0 ? withIt({ amount }) : reopened(facts, own.statementDate), isSure }
}

/**
 * What leaves for the bills of one card up to a day, if nobody does anything. What is planned is
 * played into the facts day by day, and `cardBills` says what becomes of each bill, as it does every
 * night. So the days ahead cannot say anything else than the days themselves will.
 *
 * One thing time does not settle: a bill that waits for a person. It leaves on its due day, or today
 * when it is late, and what is planned to pay it later comes off. Once the next bill is out it is on
 * that one. When only the account that pays the card by then counts, it leaves with that one.
 */
export function billsAhead(
  account: CardAccount,
  known: CardFacts,
  planned: readonly PlannedEntry[],
  ahead: Ahead,
): readonly BillAhead[] {
  const { today, until, counts } = ahead
  let then: CardThen = { facts: withoutOldDays(known), isSure: true }
  let waiting = planned.toSorted((a, b) => (a.entry.date < b.entry.date ? -1 : 1))
  const playUntil = (day: DateKey) => {
    for (const one of waiting.filter(({ entry }) => entry.date <= day)) {
      then = afterPlanned(account, then, one, ahead)
    }
    waiting = waiting.filter(({ entry }) => entry.date > day)
  }

  const gone: BillAhead[] = []
  /** What waits for a person, the oldest first. */
  let open: readonly BillAhead[] = []
  for (;;) {
    const bill = then.facts.bills.at(-1)
    if (bill === undefined || bill.statementDate >= until) break
    const { statementDate, dueDate, endsOn, paidFromId } = bill
    const isLate = dueDate < today
    const on = isLate ? today : dueDate
    playUntil(on)
    const due = last(then.facts, addDays(on, 1))
    const leaves = { statementDate, dueDate, on, paidFromId }
    if (due !== undefined && due.taken > 0) {
      // One that was taken as paid before today has left already.
      open = lowerTo(open, due.taken)
      if (!isLate) gone.push(...open, { ...leaves, amount: due.taken - total(open) })
      open = []
    } else if (due !== undefined) {
      open = lowerTo(open, Math.min(total(open) - due.paid, due.left))
      open = [...open, { ...leaves, amount: due.left - total(open) }]
    }

    playUntil(endsOn)
    // Only what waits is in `open` by now, and what was paid since comes off it.
    if (open.length > 0) open = lowerTo(open, last(then.facts, endsOn)?.left ?? 0)
    if (endsOn >= until) break
    then = { ...then, facts: withNextBill(account, then.facts, endsOn) }
    // Nothing is on the card any more, and nothing will be.
    if (waiting.length === 0 && (last(then.facts, addDays(endsOn, 1))?.left ?? 0) === 0) break
    const { paidFromId: payer } = account.card
    if (counts(payer)) {
      open = open.flatMap((one) => (counts(one.paidFromId) ? [{ ...one, paidFromId: payer }] : []))
    }
  }
  return [...gone, ...open].filter(({ on, amount }) => on <= until && amount > 0)
}
