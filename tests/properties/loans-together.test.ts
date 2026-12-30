import * as fc from "fast-check"
import { expect, it } from "vitest"
import {
  isOwed,
  type LoanMove,
  type LoanState,
  payoffTogether,
} from "../../src/modules/money/domain"
import { interestBetween, nextInterest, rateOf } from "../../src/modules/money/domain/interest"
import { nextOn } from "../../src/modules/money/domain/month-day"
import { addDays, addMonths, type DateKey } from "../../src/shared/date"
import type { Paise } from "../../src/shared/money"
import { cases, time } from "./check-rows"

/*
 * When loans are gone that are paid with the same sum each month, worked out once more: one day after
 * another, with no month left out and nothing worked out ahead.
 */

const today: DateKey = "2026-12-25"
const until: DateKey = "2031-12-31"
const isLastOfMonth = (day: DateKey) => addDays(day, 1).endsWith("-01")

function dayByDay(all: readonly LoanState[], extra: Paise) {
  const loans = all
    .filter(isOwed)
    .map((state) => ({
      ...{ state, others: state.others ?? [], owed: state.owed, from: state.addedUpTo },
      ...{ hasBegun: state.owed > 0, goneOn: state.addedUpTo, interest: 0 },
      // The last month that was paid, and what is still owed of what was owed right after it.
      ...{ paidIn: "", left: 0 },
    }))
    .sort(
      (a, b) =>
        Number(b.owed > 0) - Number(a.owed > 0) ||
        rateOf(b.state.terms) - rateOf(a.state.terms) ||
        a.owed - b.owed,
    )
  type Loan = (typeof loans)[number]
  const [first] = loans
  if (first === undefined) return "cleared"

  const paymentOf = (loan: Loan) => loan.state.payment + (loan === first ? extra : 0)
  const find = (id: string | undefined) => loans.find(({ state }) => state.id === id)
  const lower = (loan: Loan, most: Paise, day: DateKey): Paise => {
    const paid = Math.max(0, Math.min(most, loan.owed))
    loan.owed -= paid
    loan.left = Math.min(loan.left, Math.max(0, loan.owed))
    if (paid > 0 && loan.owed === 0) loan.goneOn = day
    return paid
  }
  const isLater = (day: DateKey, isAny: (move: LoanMove) => boolean) => (loan: Loan) =>
    loan.others.some((move) => move.change < 0 && move.on >= day && isAny(move))
  const hasStarted = ({ state }: Loan, day: DateKey) =>
    state.nextPayment.slice(0, 7) <= day.slice(0, 7)

  let over = 0
  let gone: readonly Loan[] = []
  for (let day = addDays(today, 1); day <= until; day = addDays(day, 1)) {
    const month = day.slice(0, 7)
    const paying = loans.filter((loan) => hasStarted(loan, day))
    if (day.endsWith("-01")) {
      const willBorrow = isLater(day, () => true)
      gone = paying.filter((loan) => loan.hasBegun && loan.owed <= 0 && !willBorrow(loan))
      over = gone.reduce((sum, loan) => sum + paymentOf(loan), 0)
    }
    for (const loan of loans) {
      const next = nextInterest(loan.state.terms, loan.from)
      if (next.day !== day) continue
      const more = interestBetween(loan.from, day, Math.max(0, loan.owed), next.terms)
      loan.owed += more
      loan.interest += more
      loan.from = day
    }
    for (const loan of loans) {
      for (const { on, change, between } of loan.others) {
        if (on !== day || change >= 0) continue
        const other = find(between)
        loan.owed += other === undefined ? 0 - change : lower(other, 0 - change, day)
        loan.hasBegun ||= loan.owed > 0
      }
    }
    for (const loan of paying) {
      if (loan.state.terms.paymentDay !== Number(day.slice(8))) continue
      loan.paidIn = month
      if (loan.hasBegun && !gone.includes(loan))
        over += paymentOf(loan) - lower(loan, paymentOf(loan), day)
      loan.left = Math.max(0, loan.owed)
      const waits = paying.findIndex((next) => next.owed > 0 && next.paidIn !== month)
      for (const next of waits < 0 ? paying : paying.slice(0, waits))
        over -= lower(next, Math.min(over, next.left), day)
      if (waits < 0) over = 0
    }
    for (const loan of loans) {
      for (const { on, change, between } of loan.others)
        if (on === day && change > 0 && find(between) === undefined) lower(loan, change, day)
    }
    const isNew = ({ between }: LoanMove) => find(between) === undefined
    const isOver = loans.every((loan) => loan.owed <= 0 && !isLater(addDays(day, 1), isNew)(loan))
    if (isLastOfMonth(day) && isOver) {
      const date = loans
        .map(({ goneOn }) => goneOn)
        .toSorted()
        .at(-1)
      return { date, interest: loans.reduce((sum, { interest }) => sum + interest, 0) }
    }
  }
  return "later"
}

const rupees = (min: number, max: number) => fc.integer({ min, max }).map((one) => one * 100)
const drawnLoan = fc.record({
  // Below zero, more was paid than was owed.
  owed: rupees(-3_000, 9_000),
  rateBps: fc.constantFrom(null, 0, 1200, 3600),
  day: fc.constantFrom(1, 5, 5, 10, 20, 28),
  payment: rupees(100, 4_000),
  // Months that are paid already.
  wait: fc.constantFrom(0, 0, 0, 1, 3),
})
/** From one of them to another, or to or from any other account. */
const drawnMove = fc.record({
  ...{ from: fc.nat(3), to: fc.nat(3), amount: rupees(1, 5_000) },
  ahead: fc.integer({ min: 1, max: 240 }),
})

it(
  "loans that are paid together are gone on the day on which day by day nothing is owed",
  time,
  async () => {
    const seen = new Set<string>()
    await fc.assert(
      fc.property(
        fc.array(drawnLoan, { minLength: 1, maxLength: 3 }),
        fc.array(drawnMove, { maxLength: 4 }),
        fc.constantFrom(0, 0, 500_00, 2_000_00),
        (loans, moves, extra) => {
          const states = loans.map(({ rateBps, day, wait, ...loan }, index): LoanState => {
            const others = moves.flatMap(({ from, to, ahead, amount }): LoanMove[] => {
              if (from === to || (from !== index && to !== index)) return []
              const other = from === index ? to : from
              return [
                {
                  ...{ on: addDays(today, ahead), change: from === index ? -amount : amount },
                  ...(other < loans.length && { between: String(other) }),
                },
              ]
            })
            return {
              ...{ ...loan, id: String(index), addedUpTo: today },
              terms: { rateBps, paymentDay: day, since: null, earlier: [] },
              nextPayment: addMonths(nextOn(day, today), wait),
              others: others.sort((a, b) =>
                a.on === b.on ? a.change - b.change : a.on < b.on ? -1 : 1,
              ),
            }
          })
          const is = dayByDay(states, extra)
          const said = payoffTogether(states, extra)
          seen.add(typeof is === "string" ? is : moves.length > 0 ? "with others" : "alone")
          if (is === "cleared") expect(said.ends).toBe("cleared")
          else if (is === "later") expect(said.ends !== "on" || said.date > until).toBe(true)
          else expect(said).toMatchObject({ ends: "on", ...is })
        },
      ),
      { numRuns: cases },
    )
    expect([...seen]).toEqual(expect.arrayContaining(["alone", "cleared", "with others"]))
  },
)
