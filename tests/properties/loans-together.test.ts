import * as fc from "fast-check"
import { expect, it } from "vitest"
import {
  inPayoffOrder,
  isOwed,
  type LoanMove,
  type LoanState,
  payoff,
  payoffTogether,
} from "../../src/modules/money/domain"
import { interestBetween, nextInterest, rateOf } from "../../src/modules/money/domain/interest"
import { nextOn } from "../../src/modules/money/domain/month-day"
import { addDays, addMonths, type DateKey } from "../../src/shared/date"
import type { Paise } from "../../src/shared/money"
import { cases, time } from "./check-rows"

/*
 * When loans are gone that are paid with the same sum each month, worked out once more from the rule:
 * one day after another, with no month left out and nothing worked out ahead.
 *
 * Each loan is paid on its own day. From the month after a loan was cleared, its payment is added to
 * that of the next one: the highest rate first, and those of one rate as they are listed. What is left
 * over of a payment stays with the person and pays nothing. A loan that was cleared before gives its
 * payment from the month of its next one on.
 */

const today: DateKey = "2026-12-25"
const until: DateKey = "2031-12-31"
const monthOf = (day: DateKey) => day.slice(0, 7)

interface Loan {
  state: LoanState
  others: readonly LoanMove[]
  owed: Paise
  /** Up to where its interest is added. */
  from: DateKey
  interest: Paise
  goneOn: DateKey
}

/**
 * Whether something is owed on it, or will be once more is moved out of it than was overpaid, in the
 * month that begins or whenever it is.
 */
const isOwedFrom = ({ owed, others }: Loan, from: DateKey, when: "this month" | "ever") => {
  let most = owed
  for (const { on, change } of others) {
    if (on < from || (when === "this month" && monthOf(on) !== monthOf(from))) continue
    if (change < 0) most -= change
  }
  return most > 0
}

/**
 * The loans at the end of each day after `today`, for ever. Payments of cleared loans go to the next
 * one in the sum. What `really` happens is that they stay until somebody moves them.
 */
function* eachDay(all: readonly LoanState[], really = false) {
  const rate = ({ state }: Pick<Loan, "state">) => rateOf(state.terms)
  const loans = all
    .map((state): Loan => {
      const { owed, addedUpTo: from, others = [] } = state
      return { state, others, owed, from, interest: 0, goneOn: from }
    })
    .sort((a, b) => rate(b) - rate(a))
  const isPaidIn = ({ state }: Loan, day: DateKey) => monthOf(state.nextPayment) <= monthOf(day)
  const find = (id: string | undefined) => loans.find(({ state }) => state.id === id)
  const lower = (loan: Loan, most: Paise, day: DateKey): Paise => {
    const paid = Math.max(0, Math.min(most, loan.owed))
    loan.owed -= paid
    if (paid > 0 && loan.owed === 0) loan.goneOn = day
    return paid
  }

  let handedOn = 0
  let next: Loan | undefined
  for (let day = addDays(today, 1); ; day = addDays(day, 1)) {
    if (!really && (day.endsWith("-01") || day === addDays(today, 1))) {
      handedOn = loans
        .filter((loan) => !isOwedFrom(loan, day, "ever"))
        .filter((loan) => isPaidIn(loan, day))
        .reduce((sum, loan) => sum + loan.state.payment, 0)
      next = loans.find((loan) => isOwedFrom(loan, day, "this month"))
    }
    for (const loan of loans) {
      const charged = nextInterest(loan.state.terms, loan.from)
      if (charged.day !== day) continue
      const more = interestBetween(loan.from, day, Math.max(0, loan.owed), charged.terms)
      loan.owed += more
      loan.interest += more
      loan.from = day
    }
    for (const loan of loans) {
      for (const { on, change, between } of loan.others) {
        if (on !== day || change >= 0) continue
        const other = find(between)
        loan.owed += other === undefined ? 0 - change : lower(other, 0 - change, day)
      }
    }
    for (const loan of loans) {
      if (loan.state.terms.paymentDay !== Number(day.slice(8)) || !isPaidIn(loan, day)) continue
      lower(loan, loan.state.payment + (loan === next ? handedOn : 0), day)
    }
    for (const loan of loans) {
      for (const { on, change, between } of loan.others)
        if (on === day && change > 0 && find(between) === undefined) lower(loan, change, day)
    }
    yield { day, loans }
  }
}

function dayByDay(all: readonly LoanState[]) {
  if (!all.some(isOwed)) return "cleared"
  for (const { day, loans } of eachDay(all)) {
    if (day > until) return "later"
    const isNew = ({ on, change, between }: LoanMove) =>
      change < 0 && on > day && !loans.some(({ state }) => state.id === between)
    const isOver = loans.every(({ owed, others }) => owed <= 0 && !others.some(isNew))
    // A payment of the same month can still move to one that was cleared before it.
    if (!isOver || monthOf(addDays(day, 1)) === monthOf(day)) continue
    const date = loans.map(({ goneOn }) => goneOn).reduce((last, on) => (on > last ? on : last))
    return { date, interest: loans.reduce((sum, { interest }) => sum + interest, 0) }
  }
  throw new Error("the days ended")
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
  ...{ from: fc.nat(4), to: fc.nat(4), amount: rupees(1, 5_000) },
  ahead: fc.integer({ min: 1, max: 240 }),
})
const inTime = (a: LoanMove, b: LoanMove) =>
  a.on === b.on ? a.change - b.change : a.on < b.on ? -1 : 1

/** Up to four loans, with what else is planned for them. */
const drawnLoans = fc
  .tuple(
    fc.array(drawnLoan, { minLength: 1, maxLength: 4 }),
    fc.oneof(fc.constant([]), fc.array(drawnMove, { minLength: 1, maxLength: 4 })),
  )
  .map(([loans, moves]) =>
    loans.map(({ rateBps, day, wait, ...loan }, index): LoanState => {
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
        ...{ ...loan, id: String(index), addedUpTo: today, others: others.sort(inTime) },
        terms: { rateBps, paymentDay: day, since: null, earlier: [] },
        nextPayment: addMonths(nextOn(day, today), wait),
      }
    }),
  )
const extras = fc.constantFrom(0, 0, 500_00, 1_000_00, 2_000_00, 7_000_00)
const about = { numRuns: cases }

/** The day on which all is paid off, to compare it with another. */
const goneOn = (states: readonly LoanState[]) => {
  const said = payoffTogether(states)
  return said.ends === "on" ? said.date : said.ends === "cleared" ? "" : "for ever"
}

it(
  "loans that are paid together are gone on the day on which day by day nothing is owed",
  time,
  async () => {
    const seen = new Set<string>()
    await fc.assert(
      fc.property(drawnLoans, (states) => {
        const is = dayByDay(states)
        const said = payoffTogether(states)
        const hasOthers = states.some(({ others = [] }) => others.length > 0)
        seen.add(typeof is === "string" ? is : hasOthers ? "with others" : "alone")
        if (is === "cleared") expect(said.ends).toBe("cleared")
        else if (is === "later") expect(said.ends !== "on" || said.date > until).toBe(true)
        else expect(said).toMatchObject({ ends: "on", ...is })
      }),
      about,
    )
    expect([...seen]).toEqual(expect.arrayContaining(["alone", "cleared", "with others"]))
  },
)

it("more that is paid each month never gives a later day", time, async () => {
  let sooner = 0
  await fc.assert(
    fc.property(drawnLoans, extras, rupees(1, 5_000), (states, extra, more) => {
      // In the payment of the one that "Make this my plan" names, also where that one is not the next.
      const [first] = inPayoffOrder(states.filter(isOwed))
      const [without = "", some = "", most = ""] = [0, extra, extra + more].map((one) =>
        goneOn(
          states.map((loan) => (loan === first ? { ...loan, payment: loan.payment + one } : loan)),
        ),
      )
      expect(some <= without && most <= some).toBe(true)
      if (most < without) sooner++
    }),
    about,
  )
  expect(sooner).toBeGreaterThan(cases / 10)
})

it(
  "the day is the same on each day of a month, whatever was paid in it by then",
  time,
  async () => {
    let paid = 0
    /** The loans as they stand at the end of a day of January, once all of its payments were made. */
    const standOn = (states: readonly LoanState[], day: DateKey): LoanState[] => {
      for (const { day: now, loans } of eachDay(states, true)) {
        if (now !== day) continue
        return loans.map(({ state, owed, from, others }) => {
          const rest = others.filter(({ on }) => on > day)
          // A payment of the month in which it was cleared goes nowhere.
          const last = isOwed({ owed, others: rest }) ? day : "2027-01-31"
          const nextPayment =
            state.nextPayment > last ? state.nextPayment : nextOn(state.terms.paymentDay, last)
          return { ...state, owed, addedUpTo: from, others: rest, nextPayment }
        })
      }
      throw new Error("the days ended")
    }
    await fc.assert(
      fc.property(drawnLoans, fc.nat(27), fc.nat(27), (states, one, other) => {
        const [early, late] = [Math.min(one, other), Math.max(one, other)].map((days) =>
          standOn(states, addDays("2027-01-01", days)),
        ) as [LoanState[], LoanState[]]
        fc.pre(late.some(({ owed }) => owed > 0))
        if (late.some(({ nextPayment }, index) => nextPayment !== early[index]?.nextPayment)) paid++
        expect(goneOn(late)).toBe(goneOn(early))
      }),
      about,
    )
    expect(paid).toBeGreaterThan(cases / 10)
  },
)

it("one loan is gone together with no other as it is alone", time, async () => {
  await fc.assert(
    fc.property(drawnLoans, ([loan]) => {
      if (loan === undefined) return
      const [alone, together] = [payoff(loan), payoffTogether([loan])]
      if (alone.ends === "never") expect(together).toMatchObject({ ends: "too-late" })
      else expect(together).toEqual(alone)
    }),
    about,
  )
})

/** Whether a loan at a rate is ever paid off, counted month by month for 600 years. */
function isPaidOff(
  { owed, rateBps }: { owed: Paise; rateBps: number },
  { payment, extra, every }: { payment: Paise; extra: Paise; every: number },
): boolean {
  let left = owed
  for (let month = 0; month < 7_200 && left > 0 && left < owed * 1_000; month++) {
    left = Math.max(0, left + Math.round((left * rateBps) / 120_000) - payment)
    if (month % every === every - 1) left = Math.max(0, left - extra)
  }
  return left < owed
}

it(
  "the least that is named for a loan clears it, and is the least where years are alike",
  time,
  async () => {
    let named = 0
    await fc.assert(
      fc.property(
        fc.record({ owed: rupees(1_000, 20_00_000), rateBps: fc.constantFrom(300, 600, 1200) }),
        // In months. Those of seven and eleven never fall on the same months ten years later.
        fc.constantFrom(1, 6, 12, 24, 60, 120, 7, 11, 84),
        fc.integer({ min: 1, max: 40 }),
        ({ owed, rateBps }, every, share) => {
          // Never as much as the interest, or no payment would be needed.
          const extra = Math.ceil((owed * rateBps * every * share) / (120_000 * 50))
          const others = Array.from({ length: Math.floor(1_320 / every) }, (_, index) => ({
            ...{ on: addMonths("2027-01-06", index * every + every - 1), change: extra },
          }))
          const terms = { rateBps, paymentDay: 5, since: null, earlier: [] }
          const said = payoff({
            ...{ id: "loan", terms, owed, others, payment: 1 },
            ...{ addedUpTo: "2026-12-05", nextPayment: "2027-01-05" },
          })
          if (said.ends !== "never") return
          named++
          const clears = (payment: Paise) => isPaidOff({ owed, rateBps }, { payment, extra, every })
          expect(clears(said.smallest)).toBe(true)
          if (120 % every === 0) expect(clears(said.smallest - 1)).toBe(false)
        },
      ),
      { numRuns: cases / 20 },
    )
    expect(named).toBeGreaterThan(cases / 40)
  },
)
