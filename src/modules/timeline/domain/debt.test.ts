import * as fc from "fast-check"
import { afterAll, describe, expect, it } from "vitest"
import { changeOf, type Entry, loanHolds } from "@/modules/money/domain"
import { bank, entry, loan, ravi, savings, secondLoan } from "../../../../tests/fixtures/money"
import { holds, item, snapshot } from "../../../../tests/fixtures/timeline"
import { clearedLoans, debtOf, nextPayment, payoffWith, planFor, raised } from "./debt"
import { plannedUntil } from "./movements"
import { safeToSpend } from "./safe-to-spend"
import { addDays, type DateKey } from "@/shared/date"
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

describe("the next payment of a loan", () => {
  it("is the one after it is borrowed from again, once something else has cleared it before", () => {
    // ₹1,000 are owed, and Savings pay them on the 1st. ₹200 are borrowed again on the 10th.
    const free = { ...loan, loan: { rateBps: 0, paymentDay: 5, since: null, earlier: [] } }
    const once = (id: string, change: Partial<Item>) =>
      payment({ id, seriesId: id, label: "move", rule: { repeats: "once" }, ...change })
    const facts = snapshot({
      accounts: [holds(bank, 38_400_00), holds(savings, 10_000_00), holds(free, -1_000_00)],
      items: [
        settled(payment({ amount: 500_00 })),
        ...[
          once("extra", { accountId: "savings", amount: 1_000_00, startsOn: "2027-01-01" }),
          once("again", {
            ...{ accountId: "loan", toAccountId: "savings" },
            ...{ amount: 200_00, startsOn: "2027-01-10" },
          }),
        ].map((one) => ({ item: one, settlements: [] })),
      ],
    })
    expect(nextPayment(facts, "loan")).toEqual({
      ...{ date: "2027-02-05", amount: 200_00, payerId: "bank" },
    })
    // The same when it is borrowed each month: what is paid on the 3rd has the ₹200 of the 1st as well.
    const monthly = {
      ...facts,
      items: facts.items.map((state) => {
        const { id } = state.item
        if (id === "extra")
          return {
            ...state,
            item: { ...state.item, amount: 1_200_00, startsOn: "2027-01-03" as const },
          }
        const rule = payment().rule
        return id === "again"
          ? { ...state, item: { ...state.item, startsOn: "2027-01-01" as const, rule } }
          : state
      }),
    }
    expect(nextPayment(monthly, "loan")).toMatchObject({ date: "2027-02-05", amount: 200_00 })
    const { items } = facts
    const cleared = { ...facts, items: items.filter(({ item: { id } }) => id !== "again") }
    expect(nextPayment(cleared, "loan")).toBeNull()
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

  it("take all that is owed today, whether or not something was paid since", () => {
    const payoff = waits("payoff", 1_20_000_00, "2026-12-24")
    expect(leavesToday(1_01_000_00, [payoff])).toEqual([["payoff", 1_01_000_00]])
    const some = [made(500_00, "2026-12-25")]
    expect(leavesToday(1_00_500_00, [payoff], some)).toEqual([["payoff", 1_00_500_00]])
  })

  it("take nothing when nothing was owed on their day, or on one since", () => {
    const lent = { kind: "move", accountId: "loan", toAccountId: "bank" } as const
    const again = {
      ...entry({ id: "lent", ...lent }),
      amount: 9_000_00,
      date: "2026-12-26",
    } as const
    const paid = [made(1_01_000_00, "2026-12-25"), again]
    expect(leavesToday(9_000_00, [waits("late", 5_000_00, "2026-12-24")], paid)).toEqual([])
  })

  it("take nothing when it was cleared after a check that was later than their day", () => {
    // Marked as not paid in the check of the 27th, cleared on the 28th, borrowed again on the 29th.
    const held = holds(costs, -500_00, "2026-12-27")
    const lent = { kind: "move", accountId: "loan", toAccountId: "bank" } as const
    const on = (entries: Entry[], balance: number) =>
      plannedUntil(
        snapshot({
          today: "2026-12-30",
          accounts: [holds(bank, 39_000_00, "2026-12-27"), { ...held, balance: -balance, entries }],
          items: [waits("late", 500_00, "2026-12-26")],
        }),
        "2026-12-30",
      ).map(({ amount }) => amount)
    const again = { ...entry({ id: "lent", ...lent }), amount: 500_00, date: "2026-12-29" } as const
    expect(on([], 500_00)).toEqual([500_00])
    expect(on([made(500_00, "2026-12-28"), again], 500_00)).toEqual([])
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

describe("what else is planned for a loan", () => {
  const other = (change: Partial<Item>): ItemState => ({
    item: payment({ ...{ id: "other", seriesId: "other", label: "move" }, ...change }),
    settlements: [],
  })
  const once = { rule: { repeats: "once" } } as const
  const borrowed = loan.id
  const out = { accountId: borrowed, toAccountId: "savings" } as const
  const costs = (rateBps: number) => ({
    ...loan,
    loan: { rateBps, paymentDay: 5, since: null, earlier: [] },
  })
  const owing = (owed: number, monthly: number, ...others: ItemState[]) =>
    snapshot({
      accounts: [holds(bank, 38_400_00), holds(savings, 0), holds(costs(0), -owed)],
      items: [settled(payment({ amount: monthly })), ...others],
    })
  const alone = (facts: ReturnType<typeof owing>) => debtOf(facts).loans[0]?.alone

  it("brings the day on which it is gone nearer", () => {
    const extra = other({ amount: 1_000_00, startsOn: "2027-01-10", ...once })
    expect(alone(owing(2_000_00, 1_000_00))).toMatchObject({ date: "2027-02-05", months: 2 })
    expect(alone(owing(2_000_00, 1_000_00, extra))).toMatchObject({
      ...{ date: "2027-01-10", months: 1 },
    })
  })

  it.each([
    ["2027-01-05", 4_513_61],
    ["2032-01-05", 6_088_18],
  ] as const)(
    "A63: counts for as long as the loan is followed, paid from %s",
    (startsOn, least) => {
      // ₹10,00,000 at 6% with ₹6,000 more each December, counted by hand for 600 years.
      const facts = snapshot({
        today: "2026-12-05",
        accounts: [
          holds(bank, 38_400_00, "2026-12-05"),
          holds(costs(600), -10_00_000_00, "2026-12-05"),
        ],
        items: [
          { item: payment({ amount: 100_00, startsOn }), settlements: [] },
          other({
            ...{ amount: 6_000_00, startsOn: "2027-12-20" },
            rule: { repeats: "year", every: 1, day: 20 },
          }),
        ],
      })
      expect(alone(facts)).toMatchObject({ ends: "never", smallest: least })
    },
  )

  it("can clear it before its first payment", () => {
    const extra = other({ amount: 5_000_00, startsOn: "2026-12-28", ...once })
    expect(alone(owing(2_000_00, 1_000_00, extra))).toMatchObject({
      ...{ date: "2026-12-28", months: 1, interest: 0 },
    })
  })

  it("puts it off when money is moved out of the loan, also on the day of the last payment", () => {
    const lent = other({ amount: 300_00, startsOn: "2027-01-05", ...out, ...once })
    expect(alone(owing(1_000_00, 1_000_00, lent))).toMatchObject({ date: "2027-02-05", months: 2 })
    expect(alone(owing(1_000_00, 1_300_00, lent))).toMatchObject({ date: "2027-01-05" })
  })

  it("is waited for when it is borrowed after everything was paid", () => {
    const later = other({ amount: 500_00, startsOn: "2027-03-20", ...out, ...once })
    expect(alone(owing(1_000_00, 1_000_00, later))).toMatchObject({ date: "2027-04-05" })
    const each = other({ amount: 5_000_00, startsOn: "2027-01-20", ...out })
    expect(alone(owing(1_000_00, 1_000_00, each))).toMatchObject({ ends: "too-late" })
  })

  it("is never over where it is borrowed again each month, however much is paid", () => {
    const each = other({
      ...{ amount: 500_00, startsOn: "2027-01-01", ...out },
      rule: { repeats: "month", every: 1, day: 1 },
    })
    for (const paid of [400_00, 1_000_00]) {
      const facts = owing(1_000_00, paid, each)
      expect(alone(facts)).toMatchObject({ ends: "too-late" })
      expect(payoffWith(facts, 5_000_00)).toMatchObject({ ends: "too-late" })
    }
    // Until a day it is.
    const ends = { ...each, item: { ...each.item, endsOn: "2027-06-30" as const } }
    expect(alone(owing(1_000_00, 1_000_00, ends))).toMatchObject({ date: "2027-06-05" })
  })

  it("is paid from the day on which it is borrowed, though nothing is owed today", () => {
    const later = other({ amount: 1_500_00, startsOn: "2027-01-20", ...out, ...once })
    const facts = owing(0, 1_000_00, later)
    expect(debtOf(facts)).toMatchObject({
      left: 0,
      loans: [{ owed: 0, alone: { ends: "on", date: "2027-03-05" } }],
    })
    expect(clearedLoans(facts)).toEqual([])
    // What was paid too much covers a part of it, or all.
    const over = (amount: number) => owing(-amount, 1_000_00, later)
    expect(alone(over(600_00))).toMatchObject({ date: "2027-02-05" })
    expect(debtOf(over(1_500_00)).loans).toEqual([])
    expect(clearedLoans(over(1_500_00))).toHaveLength(1)
  })

  it("is not paid off while money out of it waits, though the payment of today covers that", () => {
    const waits = other({ amount: 200_00, startsOn: "2027-01-04", ...out, ...once })
    const facts = { ...owing(0, 1_000_00, waits), today: "2027-01-05" as const }
    expect(nextPayment(facts, borrowed)).toMatchObject({ date: "2027-01-05", amount: 200_00 })
    expect(clearedLoans(facts)).toEqual([])
    // Money that comes into it takes nothing.
    const rebate = {
      ...waits,
      item: { ...waits.item, entryKind: "in", toAccountId: null },
    } as const
    expect(clearedLoans({ ...facts, items: [...facts.items.slice(0, 1), rebate] })).toHaveLength(1)
    // Once it is said not to come, it is.
    const items = facts.items.map((state): ItemState => {
      const { id: itemId } = state.item
      if (itemId !== waits.item.id) return state
      const skipped = {
        itemId,
        date: "2027-01-04",
        result: "skipped",
        transactionId: null,
      } as const
      return { ...state, settlements: [skipped] }
    })
    expect(clearedLoans({ ...facts, items })).toHaveLength(1)
  })

  it("is named when nothing pays what is borrowed", () => {
    const later = other({ amount: 1_500_00, startsOn: "2027-01-20", ...out, ...once })
    const facts = owing(0, 1_000_00, later)
    const { unplanned } = debtOf({ ...facts, items: facts.items.slice(1) })
    expect(unplanned).toMatchObject([{ id: "loan", owed: 0, state: null }])
  })

  it("counts nothing that a person is to pay", () => {
    const facts = owing(2_000_00, 1_000_00)
    const theirs = other({ accountId: "ravi", amount: 1_000_00, startsOn: "2027-01-02", ...once })
    const accounts = [...facts.accounts, holds(ravi, 0)]
    expect(alone({ ...facts, accounts, items: [...facts.items, theirs] })).toMatchObject({
      date: "2027-02-05",
    })
  })

  describe("leaves a loan gone on the day", () => {
    const seen = new Set<string>()

    it.each([1, 2, 3, 4])("on which the horizon has nothing owed any more, %s of 4", async () => {
      const day = fc.integer({ min: 1, max: 500 }).map((ahead) => addDays("2026-12-25", ahead))
      const move = fc.record({
        ...{ amount: fc.integer({ min: 1, max: 9_000 }), startsOn: day },
        way: fc.constantFrom("in", "in", "out"),
        of: fc.nat(1),
        isMonthly: fc.nat(3).map((one) => one === 0),
      })
      const drawnLoan = fc.record({
        // Below zero, more was paid than was owed.
        owed: fc.integer({ min: -9_000, max: 60_000 }),
        rateBps: fc.constantFrom(0, 900, 3_600),
        monthly: fc.integer({ min: 1_000, max: 9_000 }),
        checked: fc.integer({ min: 0, max: 19 }).map((ago) => addDays("2026-12-25", -ago)),
      })
      await fc.assert(
        fc.property(
          fc.tuple(drawnLoan, drawnLoan),
          fc.array(move, { maxLength: 3 }),
          (loans, moves) => {
            const ids = [borrowed, "second-loan"] as const
            const facts = snapshot({
              accounts: [
                ...[holds(bank, 38_400_00), holds(savings, 0)],
                ...loans.map(({ owed, rateBps, checked }, index) =>
                  holds({ ...costs(rateBps), id: ids[index] ?? "" }, -owed * 100, checked),
                ),
              ],
              items: [
                ...loans.map(({ monthly }, index) =>
                  settled(
                    payment({
                      ...{ amount: monthly * 100, toAccountId: ids[index] ?? "" },
                      ...{ id: `pays-${index}`, seriesId: ids[index] ?? "" },
                    }),
                  ),
                ),
                ...moves.map(({ amount, startsOn, way, of, isMonthly }, index) =>
                  other({
                    ...{ id: `other-${index}`, seriesId: `other-${index}`, amount: amount * 100 },
                    startsOn,
                    ...(way === "in"
                      ? { accountId: "bank", toAccountId: ids[of] ?? "" }
                      : { accountId: ids[of] ?? "", toAccountId: "savings" }),
                    // Money that is borrowed again each month would keep it from ever being gone.
                    rule:
                      isMonthly && way === "in"
                        ? { repeats: "month", every: 1, day: Number(startsOn.slice(8)) }
                        : { repeats: "once" },
                  }),
                ),
              ],
            })
            const until = addDays("2026-12-25", 4_000)
            const planned = plannedUntil(facts, until)
            const debt = debtOf(facts)
            for (const [index, { owed, rateBps, checked }] of loans.entries()) {
              const id = ids[index] ?? ""
              const said = debt.loans.find((one) => one.id === id)?.alone
              const all = planned.flatMap(({ item, on, amount }) => {
                const change = changeOf({ ...item, kind: item.entryKind, amount }, id)
                return change === 0 ? [] : [{ on, change }]
              })
              const { loan: terms } = costs(rateBps)
              const owes = (moves: typeof all, on: DateKey) =>
                0 - loanHolds(terms, { amount: -owed * 100, date: checked }, { moves, today: on })
              const owedOn = (day: DateKey) =>
                owes(
                  all.filter(({ on }) => on <= day),
                  day,
                )
              if (said === undefined) {
                expect(all.every(({ on }) => owedOn(on) <= 0)).toBe(true)
                if (all.length > 0) seen.add("never owed")
                continue
              }
              if (!said || !("date" in said) || said.date > until) {
                expect(owedOn(until)).toBeGreaterThan(0)
                continue
              }
              expect(owedOn(said.date)).toBe(0)
              expect(all.some(({ on }) => on > said.date)).toBe(false)
              // It was not gone before that day.
              const last = all.findLastIndex(({ change }) => change > 0)
              expect(all[last]?.on).toBe(said.date)
              expect(owes(all.slice(0, last), said.date)).toBeGreaterThan(0)
              const paid = all.reduce((sum, { change }) => sum + change, 0)
              expect(said.interest).toBe(paid - owed * 100)
              if (owed <= 0) seen.add("borrowed with nothing owed")
              if (all.some(({ change }) => change < 0)) seen.add("borrowed")
              if (!said.date.endsWith("-05")) seen.add("gone by another one")
            }
          },
        ),
        { numRuns: 250 },
      )
    })
    afterAll(() => {
      expect([...seen].toSorted()).toEqual([
        ...["borrowed", "borrowed with nothing owed", "gone by another one", "never owed"],
      ])
    })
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

describe("when all loans are gone", () => {
  /* ₹4,000 are left on the one that is paid on the 5th, ₹100 on the one of the 20th. No interest. */
  const free = { rateBps: 0, since: null, earlier: [] }
  const on = (today: DateKey, { left = 100_00, endsOn = null as DateKey | null } = {}) =>
    snapshot({
      today,
      accounts: [
        holds({ ...loan, loan: { ...free, paymentDay: 5 } }, -4_000_00, "2027-01-10"),
        holds({ ...secondLoan, loan: { ...free, paymentDay: 20 } }, -left, "2027-01-10"),
      ],
      items: [
        settled(payment({ amount: 1_000_00 }), "2027-01-06"),
        settled(
          { ...second, amount: 1_000_00, startsOn: "2026-06-20", endsOn },
          left === 0 ? "2027-01-21" : "2027-01-11",
        ),
      ],
    })

  it("N34: is the same day before, on and after the day of a last payment", () => {
    // From February on, 2,000 a month pay the 4,000.
    const end = { ends: "on", date: "2027-03-05" }
    expect(payoffWith(on("2027-01-19"), 0)).toMatchObject(end)
    expect(payoffWith(on("2027-01-20"), 0)).toMatchObject(end)
    expect(payoffWith(on("2027-01-21", { left: 0 }), 0)).toMatchObject(end)
  })

  it("counts the payment of a cleared loan from the next month on, and never one that ended", () => {
    // Cleared by hand before its day: the payment of January goes nowhere.
    const early = on("2027-01-11", { left: 0 })
    const items = [early.items[0], settled({ ...second, amount: 1_000_00 }, "2027-01-11")]
    const cleared = { ...early, items: items.filter((one) => one !== undefined) }
    expect(payoffWith(cleared, 0)).toMatchObject({ date: "2027-03-05" })
    // Nobody has said in January where it goes, so that of February is gone as well.
    expect(payoffWith(on("2027-02-01", { left: 0 }), 0)).toMatchObject({ date: "2027-04-05" })
    const stopped = on("2027-01-21", { left: 0, endsOn: "2027-01-20" })
    expect(payoffWith(stopped, 0)).toMatchObject({ date: "2027-05-05" })
  })
})

describe("a loan of which a later month is settled, and an earlier one is open", () => {
  // What was paid ahead for January and April has not gone out, and February is skipped.
  const facts = snapshot({
    accounts: [holds(bank, 38_400_00), holds(loan, -15_000_00)],
    items: [
      {
        ...settled(payment()),
        settlements: [
          { itemId: "pays-loan", date: "2027-01-05", result: "reopened", transactionId: null },
          { itemId: "pays-loan", date: "2027-02-05", result: "skipped", transactionId: null },
          { itemId: "pays-loan", date: "2027-04-05", result: "reopened", transactionId: null },
        ],
      },
    ],
  })

  it("is gone on the day of its last payment ahead", () => {
    const ahead = plannedUntil(facts, "2027-12-31").map(({ due }) => due)
    expect(ahead).toEqual(["2027-01-05", "2027-03-05", "2027-04-05", "2027-05-05"])
    expect(debtOf(facts).loans[0]?.alone).toMatchObject({ ends: "on", date: "2027-05-05" })
    expect(payoffWith(facts, 0)).toMatchObject({ ends: "on", date: "2027-05-05" })
  })

  it("gets something extra once what is settled is over", () => {
    expect(planFor(debtOf(facts), 1_000_00)).toMatchObject({ from: "2027-03-05" })
    const then = plannedUntil(raised(facts, { loanId: "loan", amount: 6_000_00 }), "2027-03-31")
    expect(then.map(({ due, amount }) => [due, amount])).toEqual([
      ["2027-01-05", 5_000_00],
      ["2027-03-05", 6_000_00],
    ])
  })
})

describe("something extra for a loan of which a later month is settled", () => {
  const none = { rateBps: 0, paymentDay: 5, since: "2026-06-05", earlier: [] } as const
  const open = (owed: number, { rateBps = 0, amount = 5_000_00, cleared = 0 }) =>
    snapshot({
      accounts: [
        holds({ ...loan, loan: { ...none, rateBps } }, -owed, "2026-12-05"),
        holds({ ...secondLoan, loan: none }, 0),
      ],
      items: [
        {
          ...settled(payment({ amount })),
          settlements: [
            { itemId: "pays-loan", date: "2027-01-05", result: "reopened", transactionId: null },
            { itemId: "pays-loan", date: "2027-02-05", result: "skipped", transactionId: null },
          ],
        },
        ...(cleared === 0 ? [] : [settled({ ...second, amount: cleared })]),
      ],
    })

  it("A105: saves no month when it is gone on the same day", () => {
    const facts = open(14_000_00, {})
    const all = { ends: "on", date: "2027-04-05", months: 4 }
    expect([payoffWith(facts, 0), payoffWith(facts, 1_000_00)]).toMatchObject([all, all])
  })

  it("A106: never puts off the day on which all are gone", () => {
    const facts = open(16_000_00, { cleared: 4_000_00 })
    const dates = [0, 1_000_00].map((extra) => {
      const said = payoffWith(facts, extra)
      return said.ends === "on" ? said.date : said.ends
    })
    expect(dates[1] && dates[0] && dates[1] <= dates[0], dates.join(", ")).toBe(true)
  })

  it("keeps the day on which the next loan gets what it had paid", () => {
    // The first is cleared in February, and from March on the second one gets its payment too.
    const reopened = (date: DateKey) =>
      ({ itemId: "pays-loan", date, result: "reopened", transactionId: null }) as const
    const facts = snapshot({
      today: "2027-01-10",
      accounts: [
        holds({ ...loan, loan: { ...none, rateBps: 1_200 } }, -4_900_00, "2027-01-10"),
        holds({ ...secondLoan, loan: none }, -23_000_00, "2027-01-10"),
      ],
      items: [
        {
          ...settled(payment({ startsOn: "2027-02-05" })),
          settlements: [
            ...[reopened("2027-02-05"), reopened("2027-03-05")],
            { itemId: "pays-loan", date: "2027-04-05", result: "skipped", transactionId: null },
          ],
        },
        settled({ ...second, amount: 2_000_00, startsOn: "2027-02-05" }),
      ],
    })
    const [now, more] = [payoffWith(facts, 0), payoffWith(facts, 1_000_00)]
    if (now.ends !== "on" || more.ends !== "on") throw new Error("it is cleared")
    expect(more.date <= now.date, `${more.date} after ${now.date}`).toBe(true)
  })

  it("gets nothing from a loan that is cleared for a month that is skipped there", () => {
    // ₹5,000 in January and February, and both from April on. With March it would be gone then.
    const facts = snapshot({
      accounts: [
        holds({ ...loan, loan: none }, -22_000_00, "2026-12-05"),
        holds({ ...secondLoan, loan: none }, 0),
      ],
      items: [
        settled(payment()),
        {
          ...settled({ ...second, amount: 4_000_00 }),
          settlements: [
            { itemId: "pays-second", date: "2027-03-05", result: "skipped", transactionId: null },
          ],
        },
      ],
    })
    expect(payoffWith(facts, 0)).toMatchObject({ ends: "on", date: "2027-04-05" })
  })

  it("A107: names the least that clears it once that is stored", () => {
    const facts = open(1_00_000_00, { rateBps: 1_200, amount: 500_00 })
    const own = debtOf(facts).loans[0]?.alone
    if (own?.ends !== "never") throw new Error("it is cleared")
    const endsAt = (amount: number) =>
      debtOf(raised(facts, { loanId: "loan", amount })).loans[0]?.alone?.ends
    expect(endsAt(own.smallest - 1)).toBe("never")
    expect(endsAt(own.smallest)).toBe("on")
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

const parts = [1, 2, 3, 4, 5, 6, 7, 8]
it.each(parts)(
  "something extra never puts off the day on which all loans are gone, %s of 8",
  async () => {
    const rupees = (min: number, max: number) => fc.integer({ min, max }).map((one) => one * 100)
    await fc.assert(
      fc.property(
        fc.record({
          owed: fc.tuple(rupees(-9_000, 2_00_000), rupees(1, 2_00_000)),
          pays: fc.tuple(rupees(500, 9_000), rupees(500, 9_000)),
          days: fc.tuple(fc.integer({ min: 1, max: 28 }), fc.integer({ min: 1, max: 28 })),
        }),
        rupees(1, 20_000),
        fc.constantFrom<DateKey>("2026-12-25", "2027-01-05", "2027-01-20"),
        fc.option(
          fc.record({
            ...{ amount: rupees(1, 90_000), ahead: fc.integer({ min: 1, max: 400 }) },
            way: fc.constantFrom(
              ...([
                ["bank", "loan"],
                ["bank", "second-loan"],
                ["loan", "bank"],
                ["second-loan", "bank"],
              ] as const),
            ),
          }),
        ),
        (loans, extra, today, other) => {
          const { items, ...rest } = twoLoans(today, loans)
          const now = { ...rest, items: [...items] }
          if (other !== null) {
            const { amount, ahead, way } = other
            const between = { accountId: way[0], toAccountId: way[1] }
            const once = { startsOn: addDays(today, ahead), rule: { repeats: "once" } } as const
            const one = { id: "other", seriesId: "other", label: "move", amount } as const
            now.items.push({ item: payment({ ...one, ...between, ...once }), settlements: [] })
          }
          const [without = "", less = "", more = ""] = [0, extra, extra + 500_00].map((one) => {
            const said = payoffWith(now, one)
            return said.ends === "on" ? said.date : said.ends === "cleared" ? "" : "for ever"
          })
          expect(less <= without && more <= less).toBe(true)
        },
      ),
      { numRuns: 250 },
    )
  },
)

it("names the next payment of a loan that the days ahead have, whatever else moves", async () => {
  const rupees = (max: number) => fc.integer({ min: 1, max }).map((one) => one * 100_00)
  await fc.assert(
    fc.property(
      fc.record({
        ...{ owed: fc.integer({ min: 0, max: 10 }), pays: rupees(8) },
        ...{ rateBps: fc.constantFrom(0, 1200), day: fc.integer({ min: 1, max: 28 }) },
        moves: fc.array(
          fc.record({
            ...{ amount: rupees(20), id: fc.uuid() },
            // Most of them before the next payment or the one after it.
            ahead: fc.oneof(fc.integer({ min: 0, max: 40 }), fc.integer({ min: 0, max: 250 })),
            ...{ isPaid: fc.boolean(), isMonthly: fc.boolean() },
          }),
          { maxLength: 4 },
        ),
      }),
      ({ owed, pays, rateBps, day, moves }) => {
        const own = { ...loan, loan: { rateBps, paymentDay: day, since: null, earlier: [] } }
        const monthly = { repeats: "month", every: 1 } as const
        const startsOn = `2026-06-${String(day).padStart(2, "0")}` as DateKey
        const facts = snapshot({
          accounts: [holds(bank, 0), holds(savings, 0), holds(own, -owed * 100_00)],
          items: [
            settled(payment({ amount: pays, startsOn, rule: { ...monthly, day } }), "2026-12-26"),
            ...moves.map(({ id, amount, ahead, isPaid, isMonthly }) => {
              const from = addDays("2026-12-25", ahead)
              const rule = isMonthly
                ? { ...monthly, day: Number(from.slice(8)) }
                : ({ repeats: "once" } as const)
              const [accountId, toAccountId] = isPaid ? ["savings", "loan"] : ["loan", "savings"]
              const about = { id, seriesId: id, label: "move", startsOn: from } as const
              return {
                item: payment({ ...about, amount, rule, accountId, toAccountId }),
                settlements: [],
              }
            }),
          ],
        })
        const first = plannedUntil(facts, "2027-12-25").find(
          ({ item: { id } }) => id === "pays-loan",
        )
        const named = nextPayment(facts, "loan")
        if (first) expect(named).toMatchObject({ date: first.on, amount: first.amount })
        else expect(named === null || named.date > "2027-12-25").toBe(true)
      },
    ),
    { numRuns: 3_000 },
  )
})

it.each(parts)("costs the same on the slider as on the horizon, %s of 8", async () => {
  const rupees = (min: number, max: number) => fc.integer({ min, max }).map((one) => one * 100)
  const own = [loan, secondLoan, { ...loan, id: "third-loan" }]
  const drawnLoan = fc.record({
    ...{ owed: rupees(0, 5_000), rateBps: fc.constantFrom(0, 1200, 3600) },
    // What comes and goes, often on one day, and also on that of the payment.
    moves: fc.array(
      fc.record({
        // Paid to it, or given by it: to another account, or for something that it pays itself.
        ...{
          way: fc.constantFrom("paid", "given", "spent"),
          other: fc.constantFrom("bank", "savings"),
        },
        ...{ amount: rupees(1, 5_000), id: fc.uuid() },
        startsOn: fc.constantFrom<DateKey>("2027-01-10", "2027-01-10", "2027-01-20", "2027-02-05"),
      }),
      { maxLength: 4 },
    ),
  })
  await fc.assert(
    fc.property(fc.tuple(drawnLoan, drawnLoan, drawnLoan), (loans) => {
      const all = loans.map((one, index) => ({ ...one, account: own[index] ?? loan }))
      const facts = snapshot({
        accounts: [
          ...[holds(bank, 0), holds(savings, 0)],
          ...all.map(({ account, rateBps, owed }) =>
            holds(
              { ...account, loan: { rateBps, paymentDay: 5, since: null, earlier: [] } },
              -owed,
            ),
          ),
        ],
        // Each is paid in full on 5 February, and until then only what was drawn happens.
        items: all.flatMap(({ account: { id: loanId }, moves }) => [
          settled(
            payment({
              ...{ id: `pays-${loanId}`, seriesId: loanId, toAccountId: loanId },
              ...{ amount: 90_000_00, startsOn: "2027-02-05" },
            }),
          ),
          ...moves.map(({ id, way, other, amount, startsOn }) => ({
            item: payment({
              ...{ id, seriesId: id, label: "move", rule: { repeats: "once" }, amount, startsOn },
              ...(way === "paid"
                ? { accountId: other, toAccountId: loanId }
                : { accountId: loanId, toAccountId: way === "given" ? other : null }),
              ...(way === "spent" && { entryKind: "out", label: "bill" }),
            }),
            settlements: [],
          })),
        ]),
      })
      const cost = plannedUntil(facts, "2027-02-05").reduce(
        (sum, { item, amount }) => sum + (item.toAccountId?.endsWith("loan") ? amount : -amount),
        0 - loans.reduce((sum, { owed }) => sum + owed, 0),
      )
      const said = payoffWith(facts, 0)
      if (said.ends === "on") expect(said.interest).toBe(cost)
      else expect(cost).toBe(0)
    }),
    { numRuns: 250 },
  )
})
