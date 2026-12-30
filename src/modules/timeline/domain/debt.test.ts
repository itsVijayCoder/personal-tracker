import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { type Entry, payoffTogether } from "@/modules/money/domain"
import { bank, entry, loan, savings, secondLoan } from "../../../../tests/fixtures/money"
import { holds, item, snapshot } from "../../../../tests/fixtures/timeline"
import { debtOf, nextPayment, planFor, raised } from "./debt"
import { plannedUntil } from "./movements"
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

describe("a loan by the end of today", () => {
  const free = { ...loan, loan: { rateBps: 0, paymentDay: 25, since: null, earlier: [] } }
  const lent = (amount: number): Item =>
    payment({
      ...{ id: "from-loan", seriesId: "from-loan", label: "move", amount, startsOn: "2026-12-25" },
      ...{ accountId: "loan", toAccountId: "savings", rule: { repeats: "once" } },
    })

  it("has what is moved out of it today as well", () => {
    const facts = snapshot({
      accounts: [holds(bank, 38_400_00), holds(savings, 0), holds(free, -1_000_00)],
      items: [
        settled(payment({ amount: 1_000_00, startsOn: "2026-11-25" }), "2026-12-25"),
        { item: lent(300_00), settlements: [] },
      ],
    })
    expect(debtOf(facts).loans).toMatchObject([
      { owed: 1_000_00, state: { owed: 300_00 }, alone: { ends: "on", date: "2027-01-25" } },
    ])
  })

  it("has the interest that a payment of yesterday saves, before the job has run", () => {
    // ₹1,990 at 12%, of which ₹19.90 is added today. ₹1,000 of yesterday saves ₹10 of that.
    const costs = { ...free, loan: { ...free.loan, rateBps: 1_200 } }
    const held = holds(costs, -2_009_90, "2026-11-25")
    const facts = snapshot({
      accounts: [
        holds(bank, 38_400_00),
        { ...held, check: { ...held.check, amount: -1_990_00 }, entries: [] },
      ],
      items: [
        settled(payment({ amount: 1_000_00, startsOn: "2026-11-25" }), "2026-12-25"),
        {
          item: payment({
            ...{ id: "extra", seriesId: "extra", label: "move", amount: 1_000_00 },
            ...{ startsOn: "2026-12-24", rule: { repeats: "once" } },
          }),
          settlements: [],
        },
      ],
    })
    expect(debtOf(facts).loans).toMatchObject([{ state: { owed: 0 }, alone: { ends: "cleared" } }])
  })
})

describe("payments to a loan that did not leave yet", () => {
  // ₹1,00,000 at 12%, so ₹1,000 is added on the 25th.
  const costs = { ...loan, loan: { rateBps: 1200, paymentDay: 25, since: null, earlier: [] } }
  const waits = (id: string, amount: number, startsOn: DateKey): ItemState => ({
    item: payment({
      ...{ id, seriesId: id, label: "move" },
      amount,
      startsOn,
      rule: { repeats: "once" },
    }),
    settlements: [{ itemId: id, date: startsOn, result: "reopened", transactionId: null }],
  })
  const leavesToday = (owed: number, items: ItemState[], entries: Entry[] = []) => {
    const held = holds(costs, -owed, "2026-11-25")
    const facts = snapshot({
      today: "2026-12-27",
      accounts: [
        holds(bank, 1_40_000_00, "2026-12-27"),
        { ...held, check: { ...held.check, amount: -1_00_000_00 }, entries },
      ],
      items,
    })
    return plannedUntil(facts, "2026-12-27").map(({ item: { id }, amount }) => [id, amount])
  }
  const made = (amount: number, date: DateKey): Entry =>
    entry({ ...{ id: date, kind: "move", accountId: "bank", toAccountId: "loan" }, amount, date })

  it("take the interest as well that was added since", () => {
    const paid = [made(10_000_00, "2026-12-25")]
    const payoff = waits("payoff", 1_20_000_00, "2026-12-24")
    expect(leavesToday(91_000_00, [payoff], paid)).toEqual([["payoff", 91_000_00]])
  })

  it("save each other no interest", () => {
    const both = [waits("a", 50_000_00, "2026-12-24"), waits("b", 60_000_00, "2026-12-26")]
    const all = [
      ["a", 50_000_00],
      ["b", 51_000_00],
    ]
    expect(leavesToday(1_01_000_00, both)).toEqual(all)
  })

  it("take the same whether or not another one has left by now", () => {
    // ₹9,000 were borrowed after both of their days, so ₹1,10,000 is owed with the interest.
    const move = { kind: "move", accountId: "loan", toAccountId: "bank" } as const
    const lent = {
      ...entry({ id: "lent", ...move }),
      amount: 9_000_00,
      date: "2026-12-26",
    } as const
    const [a, b] = [waits("a", 1_00_000_00, "2026-12-23"), waits("b", 60_000_00, "2026-12-23")]
    const all = [
      ["a", 1_00_000_00],
      ["b", 10_000_00],
    ]
    expect(leavesToday(1_10_000_00, [a, b], [lent])).toEqual(all)
    const paid = [lent, made(1_00_000_00, "2026-12-27")]
    expect(leavesToday(10_000_00, [b], paid)).toEqual([["b", 10_000_00]])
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
