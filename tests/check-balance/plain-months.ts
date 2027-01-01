import { addDays, type DateKey } from "../../src/shared/date"

/*
 * What an ordinary household has each evening, worked out with plain sums: a salary, rent, a phone
 * bill on the card, a card that is cleared every month, and two loans. It knows nothing of the app.
 * Nothing costs interest here. That has tests of its own.
 */

export type LoanName = "Bike loan" | "Car loan" | "Card balance"
export interface PlainLoan {
  owed: number
  /** The payment of each month from a day on, the last one holds. Zero once it was stopped. */
  pays: readonly { from: DateKey; amount: number }[]
  day: number
}
export interface Plain {
  bank: number
  savings: number
  /** Owed on the card. */
  card: number
  /** Ravi owes this much. */
  ravi: number
  /** The bill that is out: what it came to, and what was paid of it since. */
  bill: { statement: DateKey; amount: number; paid: number } | null
  loans: Readonly<Partial<Record<LoanName, PlainLoan>>>
}
export interface Terms {
  payday: number
  salary: number
  rentDay: number
  rent: number
  phoneDay: number
  phone: number
  statementDay: number
  dueDay: number
  cushion: number
}

const dayOf = (date: DateKey) => Number(date.slice(8))
export const paysOn = ({ pays }: PlainLoan, date: DateKey): number =>
  pays.findLast(({ from }) => from <= date)?.amount ?? 0

/** What a payment to the card does. It pays the bill that is out, and what is over the next one. */
export const toCard = (plain: Plain, amount: number): Plain => ({
  ...{ ...plain, card: plain.card - amount },
  bill: plain.bill && { ...plain.bill, paid: plain.bill.paid + amount },
})

/** What of the bill nobody has paid. A bill is never more than what is owed by now. */
export const leftOn = ({ bill, card }: Plain): number =>
  bill === null ? 0 : Math.max(0, Math.min(bill.amount - bill.paid, card))

/** What the evening of a day brings by itself. The salary is not among it: somebody says that it is there. */
export function evening(was: Plain, terms: Terms, today: DateKey): Plain {
  const day = dayOf(today)
  let plain = was
  if (day === terms.rentDay) plain = { ...plain, bank: plain.bank - terms.rent }
  if (day === terms.phoneDay) plain = { ...plain, card: plain.card + terms.phone }
  for (const [name, loan] of Object.entries(plain.loans)) {
    if (day !== loan.day) continue
    const amount = Math.min(loan.owed, paysOn(loan, today))
    plain = {
      ...{ ...plain, bank: plain.bank - amount },
      loans: { ...plain.loans, [name]: { ...loan, owed: loan.owed - amount } },
    }
  }
  if (day === terms.dueDay) {
    // Once a part of it was paid, a person pays the rest. It is taken as paid in full or not at all.
    const left = plain.bill?.paid === 0 ? leftOn(plain) : 0
    plain = { ...toCard(plain, left), bank: plain.bank - left }
    // One that was taken as paid is over. What comes after it is for the next one.
    if (left > 0) plain = { ...plain, bill: null }
  }
  if (day === terms.statementDay)
    plain = {
      ...plain,
      bill: plain.card > 0 ? { statement: today, amount: plain.card, paid: 0 } : null,
    }
  return plain
}

/** What can be spent: what the bank has in the evening before payday, when the card is cleared too. */
export function plainSafe(plain: Plain, terms: Terms, today: DateKey): number {
  let then = plain
  let date = today
  do {
    then = evening(then, terms, date)
    date = addDays(date, 1)
  } while (dayOf(date) !== terms.payday)
  return then.bank - Math.max(0, then.card) - terms.cushion
}
