import { addDays, addMonths, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { CardAccount, CardTerms } from "./account"
import { nextOn } from "./month-day"

/** What is stored of a bill, once something of it must not move any more. */
export interface CardStatement {
  accountId: string
  statementDate: DateKey
  dueDate: DateKey
  /** Its last day, when the terms of the card were changed since. */
  endsOn: DateKey | null
  /** The account that paid it, when another one pays the card since. */
  paidFromId: string | null
  /** What was owed at the end of the statement day, below zero for a card in credit. */
  amount: Paise
  /** Compared with the real statement. Until then the entries say what the amount is. */
  confirmed: boolean
  /** Somebody said that it has not gone out yet, so time does not settle it. */
  reopened: boolean
}

/** A bill lives from the end of its statement day to the end of the next one. */
export interface BillDays {
  statementDate: DateKey
  dueDate: DateKey
  /** What is not paid by then is on the next bill. */
  endsOn: DateKey
  /** The account that it leaves. */
  paidFromId: string
  reopened: boolean
}

/** Two statements are never closer, so a late charge belongs to one of them only. */
const shortest = 7

/** The first statement day after a bill that comes neither before a day nor before it is due. */
const endOf = (
  { statementDay }: Pick<CardTerms, "statementDay">,
  { statementDate, dueDate }: Pick<BillDays, "statementDate" | "dueDate">,
  from: DateKey = dueDate,
): DateKey => {
  const days = [dueDate, from, addDays(statementDate, shortest)]
  return nextOn(statementDay, addDays(days.toSorted().at(-1) ?? from, -1))
}

/**
 * The last day of a bill that is stored. Without one of its own the terms were not changed before it
 * was over, so it goes by the day of its own statement, whatever the terms are now.
 */
export const endOfRow = (
  row: Pick<CardStatement, "statementDate" | "dueDate" | "endsOn">,
): DateKey => row.endsOn ?? endOf({ statementDay: Number(row.statementDate.slice(8)) }, row)

/** The last statement day that has ended. */
const lastStatement = (
  { statementDay }: Pick<CardTerms, "statementDay">,
  today: DateKey,
): DateKey => addMonths(nextOn(statementDay, addDays(today, -1)), -1)

/** The bill of a statement day, by what the card says now. */
export function billOfTerms({ card }: Pick<CardAccount, "card">, statementDate: DateKey): BillDays {
  const days = { statementDate, dueDate: nextOn(card.dueDay, statementDate) }
  return { ...days, endsOn: endOf(card, days), paidFromId: card.paidFromId, reopened: false }
}

/** The last bills of a card, those that matter for what is assumed. */
export const lastBills = 2

/**
 * The last two bills of a card whose statement day has ended, the older one first, by the terms of
 * the card and by what is stored of them. One of a time that the terms do not reach is left out.
 */
export function billDays(
  { card }: Pick<CardAccount, "card">,
  stored: readonly CardStatement[],
  today: DateKey,
): readonly BillDays[] {
  const known = stored
    .filter(({ statementDate }) => statementDate < today)
    .toSorted((a, b) => (a.statementDate < b.statementDate ? 1 : -1))
  const daysOf = (row: CardStatement): BillDays => ({
    ...{ statementDate: row.statementDate, dueDate: row.dueDate, reopened: row.reopened },
    endsOn: endOfRow(row),
    paidFromId: row.paidFromId ?? card.paidFromId,
  })
  const byTerms = (statementDate: DateKey) => billOfTerms({ card }, statementDate)

  const [latest] = known.map(daysOf)
  const last = lastStatement(card, today)
  const newer = latest !== undefined && last < latest.endsOn ? latest : byTerms(last)
  const before = known.map(daysOf).find(({ statementDate }) => statementDate < newer.statementDate)
  const older = [before, byTerms(addMonths(newer.statementDate, -1))].find(
    (bill) => bill?.endsOn === newer.statementDate,
  )
  return older === undefined ? [newer] : [older, newer]
}

/**
 * What has to be stored of the last bills when the terms of a card change today, as nothing of a
 * bill moves any more once it is out. Only who pays it can change until it is due.
 */
export const keptBills = (
  bills: readonly BillDays[],
  terms: CardTerms,
  today: DateKey,
): readonly Pick<CardStatement, "statementDate" | "dueDate" | "endsOn" | "paidFromId">[] =>
  bills.map((bill, index) => {
    const { statementDate, dueDate, endsOn, paidFromId } = bill
    return {
      ...{ statementDate, dueDate },
      endsOn: index === bills.length - 1 ? endOf(terms, bill, today) : endsOn,
      paidFromId: dueDate < today ? paidFromId : null,
    }
  })

/**
 * The bill that was out already when a card was added. Somebody has just said that it is not paid,
 * so one that is overdue is not taken as paid either.
 */
export function billAtStart(
  days: Pick<CardTerms, "statementDay" | "dueDay">,
  billed: Paise,
  today: DateKey,
): Omit<CardStatement, "accountId"> {
  const statementDate = lastStatement(days, today)
  const dueDate = nextOn(days.dueDay, statementDate)
  return {
    ...{ statementDate, dueDate, endsOn: null, paidFromId: null },
    ...{ amount: billed, confirmed: true, reopened: dueDate < today },
  }
}
