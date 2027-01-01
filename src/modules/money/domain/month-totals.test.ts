import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { addDays, type DateKey } from "@/shared/date"
import {
  bank,
  card,
  cash,
  deposit,
  entry,
  loan,
  meena,
  ravi,
  savings,
  secondBank,
  secondLoan,
} from "../../../../tests/fixtures/money"
import { addUpMonth, effect, type Entry, type MoneyMonth, usualDay } from "."

const december: MoneyMonth = { name: "2026-12", start: "2026-11-30", end: "2026-12-30" }
const accounts = [bank, secondBank, cash, card, savings, deposit, loan, secondLoan, ravi, meena]
const parents = new Map([
  ["lunch", "food"],
  ["coffee", "food"],
])
const total = (entries: readonly Entry[]) => addUpMonth(december, entries, { accounts, parents })
const move = (accountId: string, toAccountId: string, amount: number, change?: Partial<Entry>) =>
  entry({ kind: "move", accountId, toAccountId, amount, ...change })

const salary = entry({ kind: "in", amount: 80_000_00, date: "2026-12-05" })
const wholeMonth: readonly Entry[] = [
  salary,
  entry({ amount: 22_000_00, date: "2026-12-05", itemId: "rent", categoryId: "house" }),
  entry({ accountId: "card", amount: 240_00, date: "2026-12-06", categoryId: "lunch" }),
  entry({ accountId: "cash", amount: 1_200_00, date: "2026-12-06", categoryId: "groceries" }),
  entry({ accountId: "card", amount: 2_000_00, date: "2026-12-07", categoryId: "shopping" }),
  entry({
    kind: "back",
    accountId: "card",
    amount: 300_00,
    date: "2026-12-08",
    categoryId: "shopping",
  }),
  move("bank", "savings", 5_000_00),
  move("savings", "deposit", 1_000_00),
  move("bank", "ravi", 1_500_00),
  entry({ accountId: "ravi", amount: 500_00, date: "2026-12-10", categoryId: "fun" }),
  move("bank", "loan", 6_000_00),
  move("second-loan", "bank", 10_000_00),
  move("bank", "card", 3_000_00),
]

describe("a month added up", () => {
  const month = total(wholeMonth)

  it("counts expenses less refunds as spending, and no transfer", () => {
    // 22,000 + 240 + 1,200 + 2,000 − 300 + 500
    expect(month.spending).toBe(25_640_00)
  })

  it("leaves bills and subscriptions out of everyday spending", () => {
    expect(month.everyday).toBe(3_640_00)
  })

  it("says where the income goes, and what is not spent yet", () => {
    expect(month).toMatchObject({
      income: 80_000_00,
      saved: 5_000_00,
      lent: 1_000_00,
      // 6,000 paid, and 10,000 newly borrowed.
      toLoans: -4_000_00,
      // 80,000 − 25,640 − 5,000 − 1,000 + 4,000
      notSpentYet: 52_360_00,
    })
  })

  it("splits it by category, largest first, with smaller ones inside", () => {
    expect(month.byCategory).toEqual([
      {
        id: "house",
        amount: 22_000_00,
        largestBill: 22_000_00,
        parts: [{ id: "house", amount: 22_000_00 }],
      },
      {
        id: "shopping",
        amount: 1_700_00,
        largestBill: 0,
        parts: [{ id: "shopping", amount: 1_700_00 }],
      },
      {
        id: "groceries",
        amount: 1_200_00,
        largestBill: 0,
        parts: [{ id: "groceries", amount: 1_200_00 }],
      },
      { id: "fun", amount: 500_00, largestBill: 0, parts: [{ id: "fun", amount: 500_00 }] },
      { id: "food", amount: 240_00, largestBill: 0, parts: [{ id: "lunch", amount: 240_00 }] },
    ])
  })

  it("knows what the largest bill of a category came to", () => {
    const paid = (itemId: string | null, amount: number, change?: Partial<Entry>) =>
      entry({ itemId, amount, categoryId: "bills", ...change })
    const { byCategory } = total([
      paid("power", 900_00),
      paid("phone", 600_00),
      // A second one in the same month.
      paid("phone", 600_00, { date: "2026-12-20", accountId: "card" }),
      paid(null, 5_000_00),
    ])
    expect(byCategory).toMatchObject([{ id: "bills", amount: 7_100_00, largestBill: 1_200_00 }])
  })

  it("splits it by the account that paid, with refunds and write-offs beside them", () => {
    expect(month.byAccount).toEqual([
      { id: "bank", amount: 22_000_00 },
      { id: "card", amount: 2_240_00 },
      { id: "cash", amount: 1_200_00 },
    ])
    expect(month.refunds).toBe(300_00)
    expect(month.writtenOff).toBe(500_00)
  })

  it("has equal parts in one order, in whatever order the entries come", () => {
    const spent = ["bank", "card"].map((accountId) =>
      entry({ accountId, amount: 700_00, date: "2026-12-06", categoryId: "lunch" }),
    )
    for (const entries of [spent, spent.toReversed()]) {
      expect(total(entries).byAccount.map(({ id }) => id)).toEqual(["bank", "card"])
    }
  })

  it("has equal main categories in one order, in whatever order the entries come", () => {
    const spent = ["bills", "food", null].map((categoryId) =>
      entry({ categoryId, amount: 700_00, date: "2026-12-06" }),
    )
    for (const entries of [spent, spent.toReversed()]) {
      expect(total(entries).byCategory.map(({ id }) => id)).toEqual([null, "bills", "food"])
    }
  })

  it("splits it by day, with the part of each day that is everyday spending", () => {
    expect(month.byDay).toEqual([
      { date: "2026-12-05", spending: 22_000_00, everyday: 0 },
      { date: "2026-12-06", spending: 1_440_00, everyday: 1_440_00 },
      { date: "2026-12-07", spending: 2_000_00, everyday: 2_000_00 },
      { date: "2026-12-08", spending: -300_00, everyday: -300_00 },
      { date: "2026-12-10", spending: 500_00, everyday: 500_00 },
    ])
  })
})

describe("what counts in a month", () => {
  it("money between two savings accounts is not saving", () => {
    expect(total([move("savings", "deposit", 1_000_00)]).saved).toBe(0)
  })

  it("interest that savings earn is saved, and so is what is spent straight from them, less", () => {
    const interest = entry({ kind: "in", accountId: "deposit", amount: 700_00 })
    const holiday = entry({ accountId: "savings", amount: 900_00 })
    expect(total([interest])).toMatchObject({ income: 700_00, saved: 700_00, notSpentYet: 0 })
    expect(total([holiday])).toMatchObject({ spending: 900_00, saved: -900_00, notSpentYet: 0 })
  })

  it("a loan to a friend that is written off is spending once", () => {
    const lent = move("bank", "ravi", 500_00)
    const gone = entry({ accountId: "ravi", amount: 500_00 })
    expect(total([lent, gone])).toMatchObject({ spending: 500_00, lent: 0, notSpentYet: -500_00 })
  })

  it("a debt that need not be returned is income", () => {
    const given = entry({ kind: "in", accountId: "ravi", amount: 400_00 })
    expect(total([given])).toMatchObject({ income: 400_00, lent: 400_00, notSpentYet: 0 })
  })

  it("a new loan is not income", () => {
    expect(total([move("loan", "bank", 10_000_00)])).toMatchObject({
      income: 0,
      spending: 0,
      toLoans: -10_000_00,
      notSpentYet: 10_000_00,
    })
  })

  it("paying a card is no new spending", () => {
    expect(total([move("bank", "card", 3_000_00)])).toMatchObject({ spending: 0, notSpentYet: 0 })
  })

  it("a month of refunds alone has spending below zero", () => {
    const refund = entry({ kind: "back", accountId: "card", amount: 300_00 })
    expect(total([refund])).toMatchObject({ spending: -300_00, refunds: 300_00, byAccount: [] })
  })

  it("its first and last day do, and the days around it do not", () => {
    const on = (date: DateKey) => total([entry({ date })]).spending
    expect([on("2026-11-29"), on("2026-11-30"), on("2026-12-30"), on("2026-12-31")]).toEqual([
      0, 200_00, 200_00, 0,
    ])
  })

  it("is not added up without all of its accounts", () => {
    expect(() => total([entry({ accountId: "forgotten" })])).toThrow("not known")
  })

  it("an entry without a category stays in the total", () => {
    expect(total([entry()]).byCategory).toEqual([
      { id: null, amount: 200_00, largestBill: 0, parts: [{ id: null, amount: 200_00 }] },
    ])
  })
})

describe("days, categories and accounts", () => {
  const kind = fc.constantFrom("out", "in", "back", "move")
  const ids = accounts.map(({ id }) => id)
  const anyEntry = fc
    .record({
      kind,
      sides: fc.uniqueArray(fc.constantFrom(...ids), { minLength: 2, maxLength: 2 }),
      amount: fc.integer({ min: 1, max: 1_00_000_00 }),
      day: fc.integer({ min: 0, max: 30 }),
      categoryId: fc.constantFrom("food", "lunch", "coffee", "fun", null),
      itemId: fc.constantFrom("rent", null, null),
    })
    .map(({ sides: [from = "", to = ""], day, ...rest }) =>
      entry({
        ...rest,
        accountId: from,
        toAccountId: rest.kind === "move" ? to : null,
        date: addDays(december.start, day),
      }),
    )
  const sum = (amounts: readonly number[]) => amounts.reduce((all, amount) => all + amount, 0)
  const amounts = (parts: readonly { amount: number }[]) => sum(parts.map(({ amount }) => amount))

  it("each add up to the month's total, with refunds and write-offs", async () => {
    await fc.assert(
      fc.property(fc.array(anyEntry, { maxLength: 30 }), (entries) => {
        const month = total(entries)
        expect(sum(month.byDay.map(({ spending }) => spending))).toBe(month.spending)
        expect(sum(month.byDay.map(({ everyday }) => everyday))).toBe(month.everyday)
        expect(amounts(month.byCategory)).toBe(month.spending)
        for (const { amount, parts } of month.byCategory) expect(amounts(parts)).toBe(amount)
        expect(amounts(month.byAccount) + month.writtenOff - month.refunds).toBe(month.spending)
      }),
    )
  })

  it("what is not spent yet is what the accounts to spend from and the cards gained", async () => {
    const spendable = new Set(["bank", "second", "cash", "card"])
    await fc.assert(
      fc.property(fc.array(anyEntry, { maxLength: 30 }), (entries) => {
        const gained = entries.flatMap(effect).filter(({ accountId }) => spendable.has(accountId))
        expect(total(entries).notSpentYet).toBe(amounts(gained))
      }),
    )
  })
})

describe("a usual day", () => {
  const since = "2026-01-01"
  const usual = (today: DateKey, trackingSince: DateKey = since) =>
    usualDay(3_640_00, december, today, trackingSince)

  it("appears after seven days", () => {
    expect(usual("2026-12-05")).toBeNull()
    // 30 November to 6 December.
    expect(usual("2026-12-06")).toBe(520_00)
  })

  it("is everyday spending by the days so far", () => {
    // 26 days to Christmas Day.
    expect(usual("2026-12-25")).toBe(140_00)
  })

  it("counts all days of a month that is over", () => {
    // 3,640 / 31 = 117.419…
    expect(usual("2027-03-01")).toBe(117_42)
  })

  it("counts from the day tracking started", () => {
    expect(usual("2026-12-25", "2026-12-20")).toBeNull()
    expect(usual("2026-12-26", "2026-12-20")).toBe(520_00)
    expect(usual("2026-12-25", "2027-02-01")).toBeNull()
  })
})
