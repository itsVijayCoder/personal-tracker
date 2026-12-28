import { addMonths, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { CardAccount } from "./account"
import { cardBills, nextBill, openBill } from "./card-bills"
import type { CardFacts } from "./card-facts"
import { nextOn } from "./month-day"

/** A bill of a card with all that will be on it, as far as anybody can know today. */
export interface BillAhead {
  statementDate: DateKey
  dueDate: DateKey
  /** The day it leaves: today, when it is overdue. */
  on: DateKey
  left: Paise
  /**
   * Whether it stays open until somebody says that it is paid. Time settles a bill once its day is
   * over, but not one that a part was paid of, or that is known not to have gone out.
   */
  waits: boolean
  /** The next statement day. What is left by then is on that bill. */
  endsOn: DateKey
  /** One that is out keeps its payer, whichever pays the card since. */
  paidFromId: string
}

/** A charge that is planned for the card. */
interface Charge {
  on: DateKey
  amount: Paise
}

/**
 * The bills of one card that leave up to a day: the open one, then the one that is growing, then
 * those after it, also when nothing is on them yet. A charge is on the first statement that ends on
 * its day or later. `balance` is signed, and what a card has in credit is used up before anything is
 * due.
 */
export function billsAhead(
  account: CardAccount,
  balance: Paise,
  facts: CardFacts,
  charges: readonly Charge[],
  today: DateKey,
  until: DateKey,
): readonly BillAhead[] {
  const open = openBill(cardBills(facts, today))
  // `balance` can be the one before today's spending, and a bill is never more than what is owed.
  const left = Math.min(open?.left ?? 0, Math.max(0, -balance))
  const ahead: BillAhead[] = []
  const { dueDay, paidFromId } = account.card
  let { statementDate, dueDate } = nextBill(account, facts, { owed: -balance, left }, today)
  if (open !== undefined && left > 0) {
    const isLate = open.dueDate < today
    ahead.push({
      ...{ statementDate: open.statementDate, dueDate: open.dueDate, endsOn: open.endsOn },
      ...{ on: isLate ? today : open.dueDate, left, paidFromId: open.paidFromId },
      waits: isLate || open.paid > 0 || open.reopened,
    })
  }
  let waiting = charges
  let owed = -balance - left
  while (dueDate <= until) {
    const [last, due] = [statementDate, dueDate]
    statementDate = addMonths(statementDate, 1)
    dueDate = nextOn(dueDay, statementDate)
    owed = waiting.reduce((sum, { on, amount }) => (on <= last ? sum + amount : sum), owed)
    waiting = waiting.filter(({ on }) => on > last)
    ahead.push({
      ...{ statementDate: last, dueDate: due, endsOn: statementDate, on: due },
      ...{ left: Math.max(0, owed), waits: false, paidFromId },
    })
    owed = Math.min(0, owed)
  }
  return ahead.filter(({ on }) => on <= until)
}
