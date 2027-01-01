import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import type { MonthTotals } from "./month-totals"
import { againstLastMonth, howPaid, monthDays, whereItGoes } from "./month-view"
import type { MonthView } from "./months"

const none: MonthTotals = {
  ...{ income: 0, spending: 0, everyday: 0, saved: 0, lent: 0, toLoans: 0, notSpentYet: 0 },
  ...{ byDay: [], byCategory: [], byAccount: [], refunds: 0, writtenOff: 0 },
}
const category = (id: string | null, amount: number) => ({ id, amount, largestBill: 0, parts: [] })
/** From 1 to 10 December, seen on the 8th. */
const view = (change: Partial<MonthView> = {}, totals: Partial<MonthTotals> = {}): MonthView => ({
  ...{ today: "2026-12-08", trackingSince: "2026-01-01" },
  month: { name: "2026-12", start: "2026-12-01", end: "2026-12-10" },
  ...{ before: "2026-11-01", after: null, usualDay: null, lastMonth: null, biggest: [] },
  totals: { ...none, ...totals },
  ...change,
})
const day = (date: `${number}-${number}-${number}`, spending: number, everyday = spending) => ({
  ...{ date, spending, everyday },
})

it("has every day of the month, and nothing for those that nobody knows", () => {
  const byDay = [day("2026-12-02", 50_00), day("2026-12-05", 90_00, 0)]
  const days = monthDays(view({ trackingSince: "2026-12-04" }, { byDay }))
  expect(days.map(({ everyday }) => everyday)).toEqual([
    // An entry of a day before says something about that day alone.
    ...[null, 50_00, null, 0, 0, 0, 0, 0],
    ...[null, null],
  ])
  expect(days[4]).toEqual({ date: "2026-12-05", everyday: 0, spending: 90_00 })
  expect(monthDays(view({ trackingSince: null })).every((one) => one.spending === null)).toBe(true)
})

it("adds the accounts, what came back and what was let go up to the spending", async () => {
  const some = fc.integer({ min: 1, max: 9_99_99_999 })
  await fc.assert(
    fc.property(
      fc.array(some, { maxLength: 6 }),
      fc.option(some, { nil: 0 }),
      fc.option(some, { nil: 0 }),
      (paid, refunds, writtenOff) => {
        const byAccount = paid.map((amount, at) => ({ id: String(at), amount }))
        const spending = paid.reduce((sum, one) => sum + one, 0) - refunds + writtenOff
        const lines = howPaid({ ...none, ...{ byAccount, refunds, writtenOff, spending } })
        expect(lines.reduce((sum, { amount }) => sum + amount, 0)).toBe(spending)
        expect(lines.every(({ amount }) => amount !== 0)).toBe(true)
      },
    ),
  )
})

it("compares with last month, and names what changed most, also what is gone", () => {
  const byCategory = [category("food", 500_00), category("fun", 100_00)]
  const lastMonth = {
    spending: 1_400_00,
    byCategory: [category("food", 600_00), category("travel", 800_00)],
  }
  expect(againstLastMonth(view({ lastMonth }, { spending: 600_00, byCategory }))).toEqual({
    change: -800_00,
    most: { id: "travel", change: -800_00 },
    quietDays: 8,
  })
  expect(againstLastMonth(view())).toBeNull()
})

it("says nothing of a change below ₹50", () => {
  const lastMonth = { spending: 100_00, byCategory: [category("food", 100_00)] }
  const totals = { spending: 149_99, byCategory: [category("food", 149_99)] }
  expect(againstLastMonth(view({ lastMonth }, totals))).toMatchObject({ change: 0, most: null })
})

it("counts the days without everyday spending, and not one on which it all came back", () => {
  const byDay = [
    ...[day("2026-12-02", 300_00), day("2026-12-03", 800_00, 0)],
    ...[day("2026-12-04", -100_00), day("2026-12-05", 0)],
  ]
  const lastMonth = { spending: 0, byCategory: [] }
  // The 1st, the 3rd with a bill alone, the 6th, 7th and 8th.
  expect(againstLastMonth(view({ lastMonth }, { byDay }))?.quietDays).toBe(5)
})

describe("where the income goes", () => {
  it("adds up to the income with what is not spent yet, and leaves no part out", async () => {
    const some = fc.integer({ min: -9_99_999, max: 9_99_99_999 })
    await fc.assert(
      fc.property(
        fc.tuple(some, some, some, some, some, some),
        ([income, everyday, bills, toLoans, saved, lent]) => {
          const spending = everyday + bills
          const notSpentYet = income - spending - toLoans - saved - lent
          const parts = whereItGoes({
            ...{ ...none, income, spending, everyday, toLoans, saved, lent, notSpentYet },
          })
          expect(parts.reduce((sum, { amount }) => sum + amount, 0)).toBe(income)
          expect(parts).toHaveLength(6)
        },
      ),
    )
  })

  it("tells bills from everyday spending", () => {
    const totals = { ...none, income: 1_000_00, spending: 700_00, everyday: 200_00 }
    expect(whereItGoes({ ...totals, notSpentYet: 300_00 })).toEqual([
      { to: "bills", amount: 500_00 },
      { to: "everyday", amount: 200_00 },
      { to: "loans", amount: 0 },
      { to: "saved", amount: 0 },
      { to: "lent", amount: 0 },
      { to: "left", amount: 300_00 },
    ])
  })
})
