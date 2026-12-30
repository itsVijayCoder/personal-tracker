import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { payoffTogether } from "@/modules/money/domain"
import { bank, entry, loan, savings, secondLoan } from "../../../../tests/fixtures/money"
import { holds, item, snapshot } from "../../../../tests/fixtures/timeline"
import { debtOf, nextPayment, planFor, raised } from "./debt"
import { safeToSpend } from "./safe-to-spend"
import type { DateKey } from "@/shared/date"
import type { Item, ItemState } from "./item"

/* Christmas Day 2026. The personal loan costs 12%, the old card balance 24%, both on the 5th. */
const payment = (change: Partial<Item> = {}): Item =>
  item({
    ...{
      id: "pays-loan",
      seriesId: "loan",
      entryKind: "move",
      label: "loan",
      name: "Personal loan",
    },
    ...{ toAccountId: "loan", amount: 5_000_00, startsOn: "2026-06-05", ...change },
  })
const second = payment({ id: "pays-second", seriesId: "second-loan", toAccountId: "second-loan" })
const settled = (one: Item, openFrom: DateKey = "2026-12-06"): ItemState => ({
  ...{ item: one, settlements: [], openFrom },
})
const both = (owed = 1_00_000_00, other = 20_000_00) =>
  snapshot({
    accounts: [holds(bank, 38_400_00), holds(loan, -owed), holds(secondLoan, -other)],
    items: [settled(payment()), settled(second)],
  })

describe("the loans that something is owed on", () => {
  it("have what is owed, what is paid and the next day of it", () => {
    const { left, loans } = debtOf(both())
    expect(left).toBe(1_20_000_00)
    expect(loans).toMatchObject([
      { id: "loan", owed: 1_00_000_00, rateKnown: true, state: { nextPayment: "2027-01-05" } },
      { id: "second-loan", owed: 20_000_00, state: { payment: 5_000_00 } },
    ])
  })

  it("are none that is cleared, overpaid or closed", () => {
    const { accounts, items } = both()
    const [, first, other] = accounts
    if (first === undefined || other === undefined) throw new Error("two loans")
    const { loans } = debtOf(
      snapshot({
        accounts: [
          { ...first, closed: true },
          { ...other, balance: 0 },
        ],
        items,
      }),
    )
    expect(loans).toEqual([])
  })

  it("say that one has no payment, and count none for it", () => {
    const { loans, unplanned, states } = debtOf({
      ...both(),
      items: [settled(payment({ endsOn: "2026-12-05" })), settled(second)],
    })
    expect(loans.map(({ state }) => state === null)).toEqual([true, false])
    expect(unplanned.map(({ id }) => id)).toEqual(["loan"])
    expect(states).toHaveLength(1)
  })

  it("say when a payment never clears one, with the smallest that would", () => {
    // 1% of a lakh is ₹1,000 a month.
    const { loans } = debtOf(
      snapshot({
        accounts: [holds(loan, -1_00_000_00, "2026-12-05")],
        items: [settled(payment({ amount: 1_000_00 }))],
      }),
    )
    expect(loans).toMatchObject([{ alone: { ends: "never", smallest: 1_000_01 } }])
  })
})

describe("a payment that is due today", () => {
  const due = "2027-01-05"
  const on = (change: Partial<Item> = {}) => ({
    ...snapshot({
      ...{ today: due, accounts: [holds(bank, 38_400_00, due), holds(loan, -1_01_000_00, due)] },
      items: [settled(payment(change))],
    }),
  })

  it("is taken as made at its own amount, so that what is extra begins with the next one", () => {
    const [one] = debtOf(on()).loans
    expect(one).toMatchObject({
      owed: 1_01_000_00,
      state: { owed: 96_000_00, nextPayment: "2027-02-05" },
    })
  })

  it("clears a loan by itself, and nothing is planned on it any more", () => {
    const { loans, states } = debtOf(on({ amount: 2_00_000_00 }))
    expect(loans).toMatchObject([{ alone: { ends: "cleared" } }])
    expect(states).toMatchObject([{ owed: 0 }])
    expect(planFor(debtOf(on({ amount: 2_00_000_00 })), 1_000_00)).toBeNull()
  })

  it("is counted once when a new amount follows it", () => {
    const after = raised(on(), { loanId: "loan", amount: 7_000_00 })
    expect(debtOf(after).loans).toMatchObject([
      { state: { owed: 96_000_00, payment: 7_000_00, nextPayment: "2027-02-05" } },
    ])
  })
})

describe("a payment that has not begun yet", () => {
  it("is still there once it is raised", () => {
    const now = snapshot({
      today: "2027-01-05",
      accounts: [holds(bank, 38_400_00, "2027-01-05"), holds(loan, -1_01_000_00, "2027-01-05")],
      items: [{ item: payment({ startsOn: "2027-02-05" }), settlements: [] }],
    })
    const [one] = debtOf(raised(now, { loanId: "loan", amount: 7_000_00 })).loans
    expect(one).toMatchObject({ state: { payment: 7_000_00, nextPayment: "2027-02-05" } })
  })
})

describe("a day on which nothing was owed", () => {
  it("takes nothing of what was borrowed since", () => {
    // Paid off, so that nobody settled the 5th. ₹2,000 were borrowed on the 10th.
    const borrowed = entry({ kind: "move", accountId: "loan", toAccountId: "bank" })
    const holding = holds(loan, -2_000_00, "2026-12-20")
    const { loans } = debtOf(
      snapshot({
        today: "2027-01-10",
        accounts: [
          holds(bank, 38_400_00, "2027-01-10"),
          {
            ...holding,
            check: { ...holding.check, amount: 0 },
            entries: [{ ...borrowed, amount: 2_000_00, date: "2027-01-10" }],
          },
        ],
        items: [settled(payment({ amount: 3_000_00 }), "2027-01-05")],
      }),
    )
    expect(loans).toMatchObject([
      { owed: 2_000_00, state: { owed: 2_000_00 }, alone: { ends: "on", date: "2027-02-05" } },
    ])
  })
})

describe("what leaves next for a loan", () => {
  const free = { ...loan, loan: { rateBps: 0, paymentDay: 5, since: null, earlier: [] } }
  const owing = (today: DateKey, amount: number) =>
    snapshot({
      today,
      accounts: [holds(bank, 38_400_00, today), holds(free, -amount, today)],
      items: [settled(payment({ amount: 3_000_00 }), today)],
    })

  it("is no more than what is owed", () => {
    expect(nextPayment(owing("2026-12-25", 600_00), "loan")).toEqual({
      ...{ date: "2027-01-05", amount: 600_00, payerId: "bank" },
    })
    expect(nextPayment(owing("2026-12-25", 6_000_00), "loan")).toEqual({
      ...{ date: "2027-01-05", amount: 3_000_00, payerId: "bank" },
    })
  })

  it("is today's while that is open", () => {
    expect(nextPayment(owing("2027-01-05", 600_00), "loan")).toEqual({
      ...{ date: "2027-01-05", amount: 600_00, payerId: "bank" },
    })
  })

  it("is known also when the next months are paid already", () => {
    const facts = owing("2026-12-25", 6_000_00)
    const ahead = (["2027-01-05", "2027-02-05", "2027-03-05"] as const).map((date) => ({
      ...{ itemId: "pays-loan", date, result: "paid", transactionId: date },
    })) satisfies ItemState["settlements"]
    const items = facts.items.map((state) => ({ ...state, settlements: ahead }))
    expect(nextPayment({ ...facts, items }, "loan")).toEqual({
      ...{ date: "2027-04-05", amount: 3_000_00, payerId: "bank" },
    })
  })

  it("is nothing once nothing is owed", () => {
    expect(nextPayment(owing("2026-12-25", 0), "loan")).toBeNull()
  })
})

describe("what is paid extra", () => {
  it("goes to the loan with the highest rate", () => {
    expect(planFor(debtOf(both()), 3_000_00)).toMatchObject({
      loan: { id: "second-loan" },
      ...{ was: 5_000_00, now: 8_000_00, from: "2027-01-05", payerId: "bank" },
    })
  })

  it("goes to the smaller one of the same rate, and then to the first of them", () => {
    const same = { ...secondLoan, loan: loan.loan }
    const at = (first: number, other: number) =>
      planFor(
        debtOf(
          snapshot({
            accounts: [holds(loan, -first), holds(same, -other)],
            items: [settled(payment()), settled(second)],
          }),
        ),
        1_000_00,
      )?.loan.id
    expect(at(1_00_000_00, 20_000_00)).toBe("second-loan")
    expect(at(20_000_00, 1_00_000_00)).toBe("loan")
    expect(at(20_000_00, 20_000_00)).toBe("loan")
  })

  it("is no plan when nothing is extra, or no loan has a payment", () => {
    expect(planFor(debtOf(both()), 0)).toBeNull()
    expect(planFor(debtOf({ ...both(), items: [] }), 1_000_00)).toBeNull()
  })

  it("takes as much off safe to spend as it adds before payday", () => {
    const now = both()
    const then = raised(now, { loanId: "second-loan", amount: 8_000_00 })
    expect(safeToSpend(now).amount - safeToSpend(then).amount).toBe(3_000_00)
  })

  it("takes nothing off it from an account that does not count", () => {
    const now = snapshot({
      accounts: [holds(bank, 38_400_00), holds(savings, 90_000_00), holds(loan, -50_000_00)],
      items: [settled(payment({ accountId: "savings" }))],
    })
    const then = raised(now, { loanId: "loan", amount: 9_000_00 })
    expect(safeToSpend(then).amount).toBe(safeToSpend(now).amount)
  })
})

/** Both on a day of their own, and nothing settled that was due today. */
function twoLoans(
  today: DateKey,
  { owed, pays, days }: Record<"owed" | "pays" | "days", [number, number]>,
) {
  const on = (one: typeof loan, day: number, rateBps: number) => ({
    ...one,
    loan: { rateBps, paymentDay: day, since: null, earlier: [] },
  })
  const paid = (one: Item, amount: number, day: number) =>
    settled(
      {
        ...{ ...one, amount, rule: { repeats: "month", every: 1, day } },
        startsOn: `2026-06-${String(day).padStart(2, "0")}` as DateKey,
      },
      today,
    )
  return snapshot({
    today,
    accounts: [
      holds(bank, 0, today),
      holds(on(loan, days[0], 1200), -owed[0], today),
      holds(on(secondLoan, days[1], 2400), -owed[1], today),
    ],
    items: [paid(payment(), pays[0], days[0]), paid(second, pays[1], days[1])],
  })
}

it("the plan ends when the slider said, with the interest that it said", async () => {
  const rupees = (min: number, max: number) => fc.integer({ min, max }).map((one) => one * 100)
  await fc.assert(
    fc.property(
      fc.record({
        owed: fc.tuple(rupees(1, 2_00_000), rupees(1, 2_00_000)),
        pays: fc.tuple(rupees(500, 9_000), rupees(500, 9_000)),
        days: fc.tuple(fc.integer({ min: 1, max: 28 }), fc.integer({ min: 1, max: 28 })),
      }),
      rupees(1, 20_000),
      fc.constantFrom<DateKey>("2026-12-25", "2027-01-05", "2027-01-20"),
      (loans, extra, today) => {
        const now = twoLoans(today, loans)
        const plan = planFor(debtOf(now), extra)
        if (plan === null) return
        const then = debtOf(raised(now, { loanId: plan.loan.id, amount: plan.now }))
        expect(payoffTogether(then.states, 0)).toEqual(payoffTogether(debtOf(now).states, extra))
      },
    ),
    { numRuns: 500 },
  )
})
