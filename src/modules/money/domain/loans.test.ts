import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { addDays, addMonths, type DateKey } from "@/shared/date"
import { at, check, entry, loan } from "../../../../tests/fixtures/money"
import {
  balanceOf,
  type Entry,
  followLoan,
  inPayoffOrder,
  type Loan,
  type LoanState,
  loanStands,
  nextOn,
  payoff,
  payoffTogether,
} from "."
import { loanPayment } from "./loan-ahead"

/** ₹1,00,000 owed at 12%, checked on the payment day in December. */
const start = check({
  accountId: "loan",
  amount: -1_00_000_00,
  date: "2026-12-05",
  checkedAt: at(5, 10),
})
/** The last day on which interest was added to a loan to which nothing else happened. */
const addedUpTo = (terms: Loan, date: DateKey, today: DateKey) =>
  loanStands(terms, { amount: -100_00, date }, { moves: [], today }).from
const paid = (date: DateKey, amount: number, change: Partial<Entry> = {}) =>
  entry({ kind: "move", toAccountId: "loan", date, amount, ...change })

describe("what a loan stands at", () => {
  it("₹1,00,000 at 12% has ₹1,000.00 interest in a month, on the payment day", () => {
    // 1,00,000 × 0.12 / 12 = 1,000
    expect(balanceOf(loan, start, [], "2027-01-04")).toBe(-1_00_000_00)
    expect(balanceOf(loan, start, [], "2027-01-05")).toBe(-1_01_000_00)
  })

  it("after ₹5,000 it is ₹96,000.00, and the next month is charged on that", () => {
    const payments = [paid("2027-01-05", 5_000_00), paid("2027-02-05", 5_000_00)]
    // 1,00,000 + 1,000 − 5,000, then 96,000 + 960 − 5,000
    expect(balanceOf(loan, start, payments, "2027-01-05")).toBe(-96_000_00)
    expect(balanceOf(loan, start, payments, "2027-02-05")).toBe(-91_960_00)
  })

  it("the first ten days cost ₹328.77, and the month after them a full month", () => {
    const later = { ...start, date: "2026-12-26" } as const
    // 1,00,000 × 0.12 × 10 / 365 = 328.767…
    expect(balanceOf(loan, later, [], "2027-01-05")).toBe(-1_00_328_77)
    // 1,00,328.77 × 0.12 / 12 = 1,003.2877
    expect(balanceOf(loan, later, [], "2027-02-05")).toBe(-1_01_332_06)
  })

  it("a payment between two payment days lowers the interest of that month", () => {
    // (1,00,000 − 10,000) × 0.12 / 12 = 900
    const between = [paid("2026-12-15", 10_000_00)]
    expect(balanceOf(loan, start, between, "2026-12-31")).toBe(-90_000_00)
    expect(balanceOf(loan, start, between, "2027-01-05")).toBe(-90_900_00)
  })

  it("a check on the payment day holds that day's interest already", () => {
    const sameDay = paid("2026-12-05", 5_000_00, { enteredAt: at(5, 11) })
    expect(balanceOf(loan, start, [sameDay], "2026-12-05")).toBe(-95_000_00)
  })

  it("a new loan is owed from the day it is paid out", () => {
    const opening = check({ ...start, amount: 0, date: "2026-12-26", checkedAt: at(26, 10) })
    const payout = entry({
      kind: "move",
      accountId: "loan",
      toAccountId: "bank",
      amount: 1_00_000_00,
      date: "2026-12-26",
      enteredAt: at(26, 11),
    })
    expect(balanceOf(loan, opening, [payout], "2027-01-05")).toBe(-1_00_328_77)
  })

  it("half a paisa of interest is a whole one", () => {
    // 0.50 × 0.12 / 12 = 0.005, and 0.49 × 0.12 / 12 = 0.0049
    expect(balanceOf(loan, { ...start, amount: -50 }, [], "2027-01-05")).toBe(-51)
    expect(balanceOf(loan, { ...start, amount: -49 }, [], "2027-01-05")).toBe(-49)
  })

  it("an overpaid loan stays above zero and earns nothing", () => {
    const payments = [paid("2026-12-10", 1_00_500_00)]
    expect(balanceOf(loan, start, payments, "2027-03-05")).toBe(500_00)
  })

  it("no rate is no interest", () => {
    const friendly = { ...loan, loan: { rateBps: null, paymentDay: 5, since: null, earlier: [] } }
    expect(balanceOf(friendly, start, [paid("2027-01-05", 5_000_00)], "2027-02-05")).toBe(
      -95_000_00,
    )
  })
})

describe("a loan whose terms have changed", () => {
  /** On the 5th at 12% until 4 February, then on the 20th at 24%. */
  const terms: Loan = {
    rateBps: 2400,
    paymentDay: 20,
    since: "2027-02-20",
    earlier: [{ rateBps: 1200, paymentDay: 5, since: null, until: "2027-02-04" }],
  }
  const changed = { ...loan, loan: terms }

  it("was charged by the old ones up to their last day", () => {
    expect(balanceOf(changed, start, [], "2027-01-05")).toBe(-1_01_000_00)
    // The 20th of January does not count, as the 5th was still the day.
    expect(balanceOf(changed, start, [], "2027-02-19")).toBe(-1_01_000_00)
  })

  it("is charged by the new ones for all that was not added yet, by the day", () => {
    // 1,01,000 × 0.24 × 46 / 365 = 3,054.90, then 1,04,054.90 × 0.02 = 2,081.10
    expect(balanceOf(changed, start, [], "2027-02-20")).toBe(-1_04_054_90)
    expect(balanceOf(changed, start, [], "2027-03-20")).toBe(-1_06_136_00)
  })

  it("follows each of several changes in its time", () => {
    const between = { paymentDay: 1, since: "2027-03-01", until: "2027-03-15" } as const
    const twice: Loan = {
      ...terms,
      since: "2027-05-20",
      earlier: [...terms.earlier, { rateBps: 2400, ...between }],
    }
    const days: DateKey[] = ["2027-01-05", "2027-03-01", "2027-05-20"]
    for (const day of days) expect(addedUpTo(twice, "2026-12-05", day)).toBe(day)
    expect(addedUpTo(twice, "2026-12-05", "2027-02-28")).toBe("2027-01-05")
    // No day comes round between two of them, however long that takes.
    expect(addedUpTo(twice, "2026-12-05", "2027-05-19")).toBe("2027-03-01")
  })

  it("is followed ahead in the same way", () => {
    const pay = followLoan(terms, { balance: -1_01_000_00, from: "2027-01-05" })
    // The 20th of January was left out. 1,01,000 × 0.24 × 36 / 365 = 2,390.79
    expect(pay("2027-02-10", 50_00)).toBe(50_00)
    // (1,01,000 + 2,390.79 − 50) × 0.24 × 10 / 365 = 679.50
    expect(pay("2027-02-20", 9_99_999_00)).toBe(1_04_020_29)
  })
})

describe("a loan that nothing was paid to for a year", () => {
  const before = { rateBps: 1200, paymentDay: 5, since: null, until: "2027-02-05" } as const
  /** Paid until February 2027, and again from 5 March 2028 on. */
  const again: Loan = { rateBps: 1200, paymentDay: 5, since: "2028-03-05", earlier: [before] }
  const owes = (owed: number, moves: readonly (readonly [DateKey, number])[], terms = again) => {
    const about = { ...start, amount: 0 - owed, date: "2027-02-05" as const }
    const entries = moves.map(([date, amount]) =>
      amount > 0
        ? paid(date, amount)
        : entry({ kind: "move", accountId: "loan", toAccountId: "bank", date, amount: -amount }),
    )
    return 0 - balanceOf({ ...loan, loan: terms }, about, entries, terms.since ?? "2028-03-05")
  }

  it("charges what it gives from its own day on", () => {
    // From 5 February to 5 March: 400 × 0.01
    expect(owes(0, [["2028-02-05", -400_00]])).toBe(404_00)
  })

  it("charges what was owed until then for the whole time", () => {
    // 100 × 0.12 × 365 / 365 = 12.00, then (112 + 400) × 0.01 = 5.12
    expect(owes(100_00, [["2028-02-05", -400_00]])).toBe(517_12)
  })

  it("charges what was paid until its own day", () => {
    // 1,000 × 0.12 × 180 / 365 = 59.18, then 659.18 × 0.12 × 214 / 365 = 46.38
    expect(owes(1_000_00, [["2027-08-04", 400_00]])).toBe(705_56)
  })

  it("takes several changes of one day as one", () => {
    const moves = [-300_00, 50_00, -150_00].map((amount) => ["2028-02-05", amount] as const)
    expect(owes(0, moves)).toBe(404_00)
  })

  it("charges nothing without a rate", () => {
    const free = { ...again, rateBps: null }
    expect(owes(100_00, [["2028-02-05", -400_00]], free)).toBe(500_00)
  })

  it("knows a month by its end", () => {
    const last = { ...again, paymentDay: 31, since: "2028-03-31" } as const
    // 400 × 0.12 × 31 / 365 = 4.08 from 29 February on, the last day of its month
    expect(owes(0, [["2028-02-29", -400_00]], last)).toBe(404_08)
    // From 28 February to 31 March no payment day is left out, so this is an ordinary month.
    const near: Loan = { rateBps: 1200, paymentDay: 31, since: "2027-03-31", earlier: [] }
    const about = { ...start, amount: 0, date: "2027-02-28" as const }
    const given = { accountId: "loan", toAccountId: "bank", amount: 400_00 }
    const entries = [entry({ kind: "move", date: "2027-03-15", ...given })]
    expect(balanceOf({ ...loan, loan: near }, about, entries, "2027-03-31")).toBe(-404_08)
  })

  it("does not charge more or less when somebody looks at it", () => {
    const pay = followLoan(again, { balance: -100_00, from: "2027-02-05" })
    expect(pay.standsOn("2027-09-01")).toEqual({ balance: -100_00, from: "2027-02-05" })
    // A payment that found nothing to pay would be no change either.
    const cleared = followLoan(again, { balance: 0, from: "2027-02-05" })
    expect(cleared("2027-09-01", 50_00)).toBe(0)
    expect(cleared.standsOn("2027-09-01")).toEqual({ balance: 0, from: "2027-02-05" })
  })

  it("is paid off with the interest of its own days", () => {
    const state = { id: "loan", terms: again, owed: 0, addedUpTo: "2027-02-05" } as const
    const others = [{ on: "2028-02-05", change: -400_00 }] as const
    const first = { payment: 500_00, nextPayment: "2028-03-05" } as const
    expect(payoff({ ...state, ...first, others })).toMatchObject({
      ...{ ends: "on", date: "2028-03-05", interest: 4_00 },
    })
  })
})

describe("a payment", () => {
  it("is never more than what is owed", () => {
    expect(loanPayment(-1_00_000_00, 5_000_00)).toBe(5_000_00)
    expect(loanPayment(-58_98, 100_00)).toBe(58_98)
    expect(loanPayment(0, 100_00)).toBe(0)
    expect(loanPayment(500_00, 100_00)).toBe(0)
  })
})

describe("the day up to which interest was added", () => {
  const terms = { rateBps: 1200, paymentDay: 5, since: null, earlier: [] }
  it.each<[DateKey, DateKey, DateKey]>([
    ["2026-12-26", "2027-01-04", "2026-12-26"],
    ["2026-12-26", "2027-01-05", "2027-01-05"],
    ["2026-12-26", "2027-02-20", "2027-02-05"],
    ["2026-12-05", "2026-12-25", "2026-12-05"],
  ])("checked on %s, on %s it is %s", (checked, today, expected) => {
    expect(addedUpTo(terms, checked, today)).toBe(expected)
  })
})

const at12: Loan = { rateBps: 1200, paymentDay: 5, since: null, earlier: [] }
/** ₹1,000 owed at 12%, checked on 5 December and paid with ₹100 from 5 January. */
const small = (change: Partial<LoanState> = {}): LoanState => ({
  id: "loan",
  terms: at12,
  owed: 1_000_00,
  addedUpTo: "2026-12-05",
  payment: 100_00,
  nextPayment: "2027-01-05",
  ...change,
})

describe("when one loan ends", () => {
  /*
   * Month  Interest  Left           Month  Interest  Left
   *   1     10.00    910.00           7     4.46     350.78
   *   2      9.10    819.10           8     3.51     254.29
   *   3      8.19    727.29           9     2.54     156.83
   *   4      7.27    634.56          10     1.57      58.40
   *   5      6.35    540.91          11     0.58       0, with a last payment of 58.98
   *   6      5.41    446.32
   */
  it("₹1,000 at ₹100 a month ends in 11 months, and the last payment is what is owed", () => {
    // Ten payments of 100 and one of 58.98 pay 1,058.98: the loan and 58.98 of interest.
    expect(payoff(small())).toEqual({
      ends: "on",
      date: "2027-11-05",
      months: 11,
      interest: 58_98,
      rateKnown: true,
    })
  })

  it("does not move on the payment day, before or after that payment is made", () => {
    const end = { ends: "on", date: "2027-11-05", interest: 48_98 }
    const waiting = small({ owed: 1_010_00, addedUpTo: "2027-01-05" })
    expect(payoff(waiting)).toMatchObject({ ...end, months: 11 })
    const made = small({ owed: 910_00, addedUpTo: "2027-01-05", nextPayment: "2027-02-05" })
    expect(payoff(made)).toMatchObject({ ...end, months: 10 })
  })

  it("charges a part month by the day", () => {
    // 1,00,000 × 0.12 × 10 / 365 = 328.77
    const whole = small({ owed: 1_00_000_00, addedUpTo: "2026-12-26", payment: 1_00_328_77 })
    expect(payoff(whole)).toMatchObject({ months: 1, date: "2027-01-05", interest: 328_77 })
  })

  it("charges a month whose payment was skipped", () => {
    // 1,000 × 1% = 10, then 1,010 × 1% = 10.10
    const skipped = small({ nextPayment: "2027-02-05", payment: 2_000_00 })
    expect(payoff(skipped)).toMatchObject({ months: 1, date: "2027-02-05", interest: 20_10 })
  })

  it("₹1,000 a month on ₹1,00,000 at 12% never clears, and ₹1,000.01 would", () => {
    const large = small({ owed: 1_00_000_00, payment: 1_000_00 })
    const never = { ends: "never", smallest: 1_000_01, rateKnown: true }
    expect(payoff(large)).toEqual(never)
    // The same once January's interest is on it.
    expect(payoff({ ...large, owed: 1_01_000_00, addedUpTo: "2027-01-05" })).toEqual(never)
    /*
     * One paisa more clears it in 97 years. After k months 1.01^k − 1 rupees are gone, which makes
     * 1,00,000 after ln(1,00,001) / ln(1.01) = 1,157, and a few more as interest is rounded up.
     */
    const slowly = payoff({ ...large, payment: 1_000_01 })
    expect(slowly.ends).toBe("on")
    expect("months" in slowly && slowly.months).toBeGreaterThanOrEqual(1157)
    expect("months" in slowly && slowly.months).toBeLessThan(1170)
  })

  it("A63: says the least that would clear it, also when that takes more than a hundred years", () => {
    // 0.5% of ₹10,00,000 is ₹5,000. One paisa more than that is a little less owed each month.
    const slow = small({ owed: 10_00_000_00, payment: 5_000_00, terms: { ...at12, rateBps: 600 } })
    expect(payoff(slow)).toMatchObject({ ends: "never", smallest: 5_000_01 })
    expect(payoff({ ...slow, payment: 5_000_01 })).toMatchObject({
      ends: "too-late",
      goesDown: true,
    })
  })

  it("A63: says the least with which less is owed each year, where more is paid once a year", () => {
    // ₹6,000 more each November. Counted by hand for 600 years, ₹4,511.16 never clears it.
    const others = Array.from({ length: 100 }, (_, year) => ({
      ...{ on: addMonths("2027-11-06", year * 12), change: 6_000_00, goesOn: year === 99 },
    }))
    const terms = { ...at12, rateBps: 600 }
    const slow = small({ owed: 10_00_000_00, payment: 4_000_00, terms, others })
    expect(payoff(slow)).toMatchObject({ ends: "never", smallest: 4_511_17 })
  })

  it("says the least that would clear it with what else is planned", () => {
    // ₹1,000 at 12%. ₹5 a month never clears it, and ₹10 would not with ₹500 more borrowed.
    const slow = small({ payment: 5_00 })
    const least = (loan: LoanState) => {
      const said = payoff(loan)
      if (said.ends !== "never") throw new Error(said.ends)
      expect(payoff({ ...loan, payment: said.smallest })).toMatchObject({ ends: "on" })
      expect(payoff({ ...loan, payment: said.smallest - 1 })).not.toMatchObject({ ends: "on" })
      return said.smallest
    }
    const borrowed = [{ on: "2027-03-10", change: -500_00 }] as const
    const extra = [{ on: "2027-03-10", change: 500_00 }] as const
    // 1% of what is owed after March, once three payments have lowered it a little.
    expect(least({ ...slow, others: borrowed })).toBe(14_86)
    // ₹11 is enough until more is borrowed.
    expect(least({ ...slow, payment: 11_00, others: borrowed })).toBe(14_86)
    expect(least({ ...slow, payment: 2_00, others: extra })).toBeLessThan(10_00)
    // The extra leaves so little that ₹9 a month is enough, which it is not by itself.
    expect(payoff(small({ payment: 9_00 }))).toMatchObject({ ends: "never" })
    expect(payoff(small({ payment: 9_00, others: extra }))).toMatchObject({ ends: "on" })
  })

  it("says so when it is what is borrowed later that a payment does not cover", () => {
    // ₹15 a month pays off ₹1,000 at 12%, but not with ₹1,00,000 more.
    const loan = small({ payment: 15_00 })
    expect(payoff(loan)).toMatchObject({ ends: "on" })
    const more = { ...loan, others: [{ on: "2027-03-10", change: -1_00_000_00 }] as const }
    const said = payoff(more)
    if (said.ends !== "never") throw new Error(said.ends)
    expect(payoff({ ...more, payment: said.smallest })).toMatchObject({ ends: "on" })
    expect(payoff({ ...more, payment: said.smallest - 1 })).not.toMatchObject({ ends: "on" })
    // Borrowed for ever, no payment clears it.
    const each = Array.from({ length: 1_300 }, (_, month) => ({
      ...{ on: addMonths("2027-01-10", month), change: -100_00 },
    }))
    expect(payoff({ ...loan, others: each })).toMatchObject({ ends: "too-late" })
  })

  it("the smallest payment is not one that rounding turns into nothing", () => {
    // 1% of 10.70 is 0.107, charged as 0.11. So 0.11 a month leaves 10.70 for ever.
    expect(payoff(small({ owed: 10_70, payment: 11 }))).toMatchObject({ smallest: 12 })
    expect(payoff(small({ owed: 10_70, payment: 12 }))).toMatchObject({ ends: "on" })
  })

  it("does not follow a loan for longer than a hundred years", () => {
    const terms = { ...at12, rateBps: null }
    const drop = small({ terms, payment: 1_00 })
    expect(payoff({ ...drop, owed: 1_200_00 })).toMatchObject({ ends: "on", months: 1200 })
    expect(payoff({ ...drop, owed: 1_201_00 })).toEqual({
      ...{ ends: "too-late", goesDown: true, rateKnown: false },
    })
  })

  it("no rate is zero interest and is said", () => {
    const terms = { ...at12, rateBps: null }
    expect(payoff(small({ terms }))).toEqual({
      ends: "on",
      date: "2027-10-05",
      months: 10,
      interest: 0,
      rateKnown: false,
    })
    expect(payoff(small({ terms: { ...terms, rateBps: 0 } }))).toMatchObject({ rateKnown: true })
  })

  it("a loan that owes nothing is cleared", () => {
    expect(payoff(small({ owed: 0 }))).toEqual({ ends: "cleared", rateKnown: true })
    expect(payoff(small({ owed: -5_00 }))).toEqual({ ends: "cleared", rateKnown: true })
  })
})

describe("when a loan ends whose terms change ahead", () => {
  /** Paid on 5 January, then by the 28th at 24%, which begins on 28 February. */
  const terms: Loan = {
    ...{ rateBps: 2400, paymentDay: 28, since: "2027-02-28" },
    earlier: [{ rateBps: 2400, paymentDay: 5, since: null, until: "2027-02-04" }],
  }
  const loanWith = (payment: number): LoanState => ({
    ...{
      id: "loan",
      terms,
      owed: 10_420_82,
      addedUpTo: "2027-01-05",
      payment,
      nextPayment: "2027-02-28",
    },
  })

  it("adds all the interest that is charged before the first payment", () => {
    // 10,420.82 × 0.24 × 54 / 365 = 370.01, so 0.83 is left, with 0.02 on it a month later.
    expect(payoff(loanWith(10_790_00))).toMatchObject({
      ...{ date: "2027-03-28", months: 2, interest: 370_03 },
    })
    expect(payoff(loanWith(10_790_83))).toMatchObject({ date: "2027-02-28", interest: 370_01 })
  })

  it("adds the interest of the old day and of the new one, also in one month", () => {
    const until = "2027-02-27"
    const both = { ...terms, earlier: terms.earlier.map((one) => ({ ...one, until }) as const) }
    // 208.42 for a month by the 5th, then 10,629.24 × 0.24 × 23 / 365 = 160.75.
    expect(payoff({ ...loanWith(10_789_99), terms: both })).toMatchObject({
      ...{ ends: "on", date: "2027-02-28", interest: 369_17 },
    })
  })

  it("is what the ledger of the loan comes to, whatever the terms", async () => {
    const day = fc.integer({ min: 1, max: 28 })
    const rateBps = fc.constantFrom(null, 0, 900, 2400, 4800)
    const ahead = fc.record({ day, rateBps, months: fc.integer({ min: 0, max: 3 }) })
    await fc.assert(
      fc.property(
        fc.record({ day, rateBps }),
        fc.option(ahead, { nil: null }),
        fc.integer({ min: 500_00, max: 50_000_00 }),
        fc.integer({ min: 500_00, max: 9_000_00 }),
        fc.integer({ min: 0, max: 40 }),
        (first, then, owed, payment, wait) => {
          const checked = addDays("2027-01-01", wait)
          const before = nextOn(first.day, checked)
          const since = then && nextOn(then.day, addMonths(before, then.months))
          const old = { rateBps: first.rateBps, paymentDay: first.day, since: null }
          const terms: Loan =
            then === null || since === null
              ? { ...old, earlier: [] }
              : {
                  ...{ rateBps: then.rateBps, paymentDay: then.day, since },
                  earlier: [{ ...old, until: addDays(since, -1) }],
                }
          const nextPayment = since ?? before
          const said = payoff({ id: "loan", terms, owed, addedUpTo: checked, payment, nextPayment })
          const about = check({ ...start, amount: -owed, date: checked })
          const paidUntil: Entry[] = []
          const owes = (date: DateKey) =>
            0 - balanceOf({ ...loan, loan: terms }, about, paidUntil, date)
          if (said.ends !== "on") {
            // It is no smaller a month later.
            const was = owes(nextPayment)
            const next = addMonths(nextPayment, 1)
            paidUntil.push(paid(nextPayment, payment))
            expect(owes(next)).toBeGreaterThanOrEqual(was)
            return
          }
          let date = nextPayment
          for (let month = 1; owes(date) > payment; month++) {
            paidUntil.push(paid(date, payment))
            date = addMonths(nextPayment, month, terms.paymentDay)
          }
          const interest = paidUntil.reduce((sum, { amount }) => sum + amount, owes(date)) - owed
          expect(said).toMatchObject({ date, interest, months: paidUntil.length + 1 })
        },
      ),
      { numRuns: 500 },
    )
  })
})

describe("what paying extra changes", () => {
  /** With something extra in the payment of the one that "Make this my plan" names. */
  const raised = (loans: readonly LoanState[], extra: number) => {
    const [first] = inPayoffOrder(loans)
    return loans.map((one) => (one === first ? { ...one, payment: one.payment + extra } : one))
  }
  const cheap = small({ payment: 500_00 })
  const dear = small({ payment: 500_00, terms: { ...at12, rateBps: 2400 } })

  it("goes to the highest rate first", () => {
    /*
     * Without: 1,010 − 500 = 510 and 1,020 − 500 = 520; 515.10 − 500 = 15.10 and
     * 530.40 − 500 = 30.40; then 15.25 and 31.01. Interest 30 + 15.50 + 0.76.
     */
    expect(payoffTogether([cheap, dear])).toMatchObject({ months: 3, interest: 46_26 })
    /*
     * With 200 more: 1,010 − 500 = 510 and 1,020 − 700 = 320; then 515.10 − 500 = 15.10, and 326.40
     * are less than 700, what is left over is not used. Then 15.25. Interest 30 + 11.50 + 0.15.
     */
    const faster = { ends: "on", months: 3, interest: 41_65, date: "2027-03-05", rateKnown: true }
    expect(payoffTogether(raised([cheap, dear], 200_00))).toEqual(faster)
    expect(payoffTogether(raised([dear, cheap], 200_00))).toEqual(faster)
  })

  it("moves a cleared loan's payment to the next one, only in this sum", () => {
    const next = small()
    const almost = small({
      owed: 500_00,
      payment: 510_00,
      terms: { ...at12, rateBps: 2400, paymentDay: 20 },
      addedUpTo: "2026-12-20",
      nextPayment: "2027-01-20",
    })
    /*
     * 500 + 10 − 510 = 0, and 1,010 − 100 = 910. Then 610 a month: 919.10 − 610 = 309.10, and
     * 309.10 + 3.09 = 312.19 is the last. Interest 20 + 9.10 + 3.09.
     */
    expect(payoffTogether([next, almost])).toMatchObject({
      months: 3,
      date: "2027-03-05",
      interest: 32_19,
    })
    expect(payoff(next)).toMatchObject({ months: 11, date: "2027-11-05" })
  })

  it.each([
    [2400, 600],
    [600, 2400],
  ])("ends with the last of them on its own day, at %i and %i", (first, second) => {
    const early = small({ payment: 1_020_00, terms: { ...at12, rateBps: first } })
    const late = small({
      payment: 1_020_00,
      terms: { ...at12, rateBps: second, paymentDay: 20 },
      addedUpTo: "2026-12-20",
      nextPayment: "2027-01-20",
    })
    expect(payoffTogether([early, late])).toMatchObject({ months: 1, date: "2027-01-20" })
  })

  it("counts a part month without a rate as nothing", () => {
    const unknown = small({
      terms: { ...at12, rateBps: null },
      addedUpTo: "2026-12-26",
      payment: 1_000_00,
    })
    expect(payoff(unknown)).toMatchObject({ months: 1, interest: 0, rateKnown: false })
  })

  it("waits for the first payment of a loan that starts later", () => {
    const later = small({ nextPayment: "2027-02-05", payment: 1_020_10 })
    // The first loan: 1,010 in January. The second: 10 and 10.10 of interest, paid in February.
    expect(payoffTogether([small({ payment: 1_010_00 }), later])).toMatchObject({
      months: 2,
      interest: 30_10,
    })
  })

  describe("in the month in which a loan is cleared", () => {
    const at0 = { ...at12, rateBps: 0 }
    const early = small({ terms: at0, owed: 1_500_00, payment: 1_000_00 })
    const late = small({
      ...{ id: "late", owed: 100_00, payment: 1_000_00, nextPayment: "2027-01-20" },
      terms: { ...at0, paymentDay: 20 },
    })

    it("uses what is left over for no other loan, so that the month holds all through it", () => {
      // 900 of the 20th are left over, and 500 are owed on the one that was paid on the 5th.
      const onThe5th = { ends: "on", date: "2027-02-05" }
      expect(payoffTogether([early, late])).toMatchObject(onThe5th)
      const paid = { ...early, owed: 500_00, nextPayment: "2027-02-05" } as const
      expect(payoffTogether([paid, late])).toMatchObject(onThe5th)
    })

    it("pays the next loan from the month after it on", () => {
      // 1,000 in January. From February on it is 1,000 and the 1,000 of the one that is gone.
      const longer = { ...early, owed: 5_000_00 }
      expect(payoffTogether([longer, late])).toMatchObject({ date: "2027-03-05", months: 3 })
      expect(payoffTogether(raised([longer, late], 1_000_00))).toMatchObject({ date: "2027-03-05" })
      expect(payoffTogether(raised([longer, late], 2_000_00))).toMatchObject({ date: "2027-02-05" })
    })

    it("waits for a next loan that is paid ahead, and uses it for no other one meanwhile", () => {
      const dear = { ...early, owed: 2_500_00, nextPayment: "2027-04-05" as const }
      const next = { ...dear, terms: { ...at0, rateBps: 100 }, id: "dear" }
      const other = { ...early, id: "other", owed: 4_000_00 }
      // The other one is gone in April. The next one gets 2,000 then, and the rest in May.
      expect(payoffTogether([late, other, next])).toMatchObject({ date: "2027-05-05" })
    })
  })

  it("does not end while more is borrowed for ever, though nothing is owed in between", () => {
    const terms = { ...at12, rateBps: 0 }
    // Known up to December 2126, and paid off a few days after each of them.
    const others = Array.from({ length: 1_200 }, (_, month) => ({
      ...{ on: addMonths("2027-01-01", month), change: -500_00, goesOn: month === 1_199 },
    }))
    const drawn = small({ terms, payment: 1_000_00, others })
    const slow = { ends: "too-late", goesDown: true }
    expect(payoff(drawn)).toMatchObject(slow)
    expect(payoffTogether(raised([drawn, small({ id: "other" })], 5_000_00))).toMatchObject(slow)
    // No payment is named as enough, as none is.
    expect(payoff({ ...drawn, payment: 400_00 })).toMatchObject(slow)
    expect(payoff({ ...drawn, others: others.slice(0, 12) })).toMatchObject({ ends: "on" })
  })

  it("N34: hands on the payment of a loan that only what was overpaid is taken out of", () => {
    const terms = { ...at12, rateBps: 0 }
    const [addedUpTo, nextPayment] = ["2027-01-10", "2027-02-05"] as const
    const owing = small({ terms, payment: 1_000_00, addedUpTo, nextPayment, owed: 6_000_00 })
    const over: LoanState = {
      ...{ ...owing, id: "other", owed: -1_000_00 },
      others: [{ on: "2027-04-10", change: -1_000_00 }],
    }
    // 2,000 in February, March and April.
    expect(payoffTogether([owing, over])).toMatchObject({ ends: "on", date: "2027-04-05" })
    // One rupee more is borrowed. It stays, and is the next one in April, once it is that far.
    const more: LoanState = { ...over, others: [{ on: "2027-04-10", change: -1_001_00 }] }
    expect(payoffTogether([owing, more])).toMatchObject({ ends: "on", date: "2027-06-05" })
  })

  it("can clear a loan that its own payment never would", () => {
    const stuck = small({ payment: 5_00 })
    expect(payoff(stuck)).toMatchObject({ ends: "never" })
    // 1,010 − 1,010
    expect(payoffTogether(raised([stuck], 1_005_00))).toMatchObject({ months: 1, interest: 10_00 })
    expect(payoffTogether([stuck])).toEqual({
      ...{ ends: "too-late", goesDown: false, rateKnown: true },
    })
  })

  it("leaves out what is cleared, and says when a rate is missing", () => {
    const unknown = small({ terms: { ...at12, rateBps: null } })
    expect(payoffTogether(raised([small({ owed: 0 })], 100_00))).toMatchObject({ ends: "cleared" })
    expect(payoffTogether([])).toEqual({ ends: "cleared", rateKnown: true })
    expect(payoffTogether([small(), unknown])).toMatchObject({ rateKnown: false })
    // 1,010 − 100 − 900 = 10, then 10.10. The cleared one gives its payment only from its next on.
    const later = small({ owed: 0, payment: 900_00, nextPayment: "2027-02-05" })
    expect(payoffTogether([small({ payment: 1_000_00 }), later])).toMatchObject({
      months: 2,
      interest: 10_10,
    })
  })
})
