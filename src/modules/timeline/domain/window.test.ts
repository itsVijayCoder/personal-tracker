import { describe, expect, it } from "vitest"
import type { DateKey } from "@/shared/date"
import { item, open, salary, snapshot, today } from "../../../../tests/fixtures/timeline"
import { changeAhead, type ItemState, mainIncomeOf, type Settlement, windowOf } from "."

const settled = (date: DateKey, result: Settlement["result"]): Settlement => ({
  itemId: "salary",
  date,
  result,
  transactionId: null,
})
const window = (items: readonly ItemState[], on: DateKey = today) =>
  windowOf(snapshot({ today: on, items, mainIncome: mainIncomeOf(items, on) }))

describe("the window of safe to spend", () => {
  it("runs from today to the day before payday", () => {
    expect(window(open(item(), salary()))).toEqual({
      from: today,
      to: "2026-12-30",
      days: 6,
      covers: "until-payday",
    })
  })

  it("is one day when payday is tomorrow", () => {
    expect(window(open(salary()), "2026-12-30")).toMatchObject({ to: "2026-12-30", days: 1 })
  })

  it("is the next seven days while a salary is due and not confirmed", () => {
    const seven = { from: today, to: "2026-12-31", days: 7, covers: "late-income" }
    expect(window(open(salary({ startsOn: "2026-12-20" })))).toEqual(seven)
    // Also on the day itself.
    expect(window(open(salary({ startsOn: "2026-12-25" })))).toEqual(seven)
  })

  it("runs to the next payday once a salary is confirmed or skipped", () => {
    const from = salary({ startsOn: "2026-11-30" })
    for (const result of ["paid", "skipped"] as const) {
      const items = [{ item: from, settlements: [settled("2026-11-30", result)] }]
      expect(window(items)).toMatchObject({ to: "2026-12-30", covers: "until-payday" })
    }
    const reopened = [{ item: from, settlements: [settled("2026-11-30", "reopened")] }]
    expect(window(reopened).covers).toBe("late-income")
  })

  it("runs to the payday after, when the next salary came early or is skipped", () => {
    const items = [{ item: salary(), settlements: [settled("2026-12-31", "paid")] }]
    // 25 December to 30 January.
    expect(window(items)).toEqual({
      from: today,
      to: "2027-01-30",
      days: 37,
      covers: "until-payday",
    })
  })

  it("follows a salary that was changed ahead", () => {
    const { ended, started } = changeAhead(salary(), "2026-12-31", "new", {
      startsOn: "2027-01-05",
    })
    expect(window(open(ended, started)).to).toBe("2027-01-04")
  })

  it("ends at the first of several main incomes, and passes over one that is over", () => {
    const pension = salary({ id: "pension", startsOn: "2026-12-29" })
    const over = {
      item: salary({ id: "old", startsOn: "2026-11-30", rule: { repeats: "once" } }),
      settlements: [settled("2026-11-30", "paid")],
    }
    const items = [over, ...open(salary(), pension)]
    for (const order of [items, items.toReversed()]) {
      expect(window(order)).toMatchObject({ to: "2026-12-28", covers: "until-payday" })
    }
  })

  it("finds a payday that is far away", () => {
    const rule = { repeats: "month", every: 6, day: 30 } as const
    expect(window(open(salary({ rule, startsOn: "2027-06-30" }))).to).toBe("2027-06-29")
    const paid = [
      {
        item: salary({ rule, startsOn: "2026-06-30" }),
        settlements: [settled("2026-06-30", "paid")],
      },
    ]
    expect(window(paid, "2026-12-01").to).toBe("2026-12-29")
    const twice = [settled("2026-06-30", "paid"), settled("2026-12-30", "paid")]
    expect(
      window([{ item: salary({ rule, startsOn: "2026-06-30" }), settlements: twice }]).to,
    ).toBe("2027-06-29")
  })

  it("is 30 days without a payday, and says so", () => {
    const thirty = { from: today, to: "2027-01-23", days: 30, covers: "no-payday" }
    expect(window(open(item()))).toEqual(thirty)
    const left = { item: salary({ startsOn: "2026-10-31", endsOn: "2026-11-30" }), settlements: [] }
    const both = [settled("2026-10-31", "paid"), settled("2026-11-30", "paid")]
    expect(window([{ ...left, settlements: both }])).toEqual(thirty)
  })
})
