import { describe, expect, it } from "vitest"
import type { DateKey } from "@/shared/date"
import { item } from "../../../../tests/fixtures/timeline"
import { billsToCome, changeAhead, type ItemState, moneyMonthOf, salariesDue } from "."

const today = "2026-12-25"
const salary = item({
  id: "salary",
  seriesId: "salary",
  entryKind: "in",
  label: "income",
  rule: { repeats: "month", every: 1, day: 31 },
  startsOn: "2026-10-31",
  isMainIncome: true,
})
const open = (...items: ItemState["item"][]): ItemState[] =>
  items.map((one) => ({ item: one, settlements: [] }))

describe("the money month of a day", () => {
  it("runs from one due date of the main income to the next", () => {
    expect(moneyMonthOf(today, "payday", open(item(), salary))).toEqual({
      name: "2026-12",
      start: "2026-11-30",
      end: "2026-12-30",
    })
  })

  it("uses the day of the first payday before it, however long ago, without overlaps", () => {
    const first = { ...salary, startsOn: "2026-12-25", rule: { ...salary.rule, day: 25 } } as const
    const monthOf = (day: DateKey) => moneyMonthOf(day, "payday", open(first))
    expect(monthOf("2026-10-24")).toEqual({
      name: "2026-10",
      start: "2026-09-25",
      end: "2026-10-24",
    })
    expect(monthOf("2026-10-25").start).toBe("2026-10-25")
    expect(monthOf("2024-01-03").start).toBe("2023-12-25")
  })

  it("starts on the day that was chosen instead", () => {
    expect(moneyMonthOf(today, 10, open(salary)).start).toBe("2026-12-10")
  })

  it("starts on the 1st without a monthly main income", () => {
    const weekly = { ...salary, rule: { repeats: "week", every: 1 } as const }
    const quarterly = { ...salary, rule: { repeats: "month", every: 3, day: 31 } as const }
    for (const items of [[], open(item()), open(weekly), open(quarterly)]) {
      expect(moneyMonthOf(today, "payday", items).start).toBe("2026-12-01")
    }
  })

  it("keeps its past when the salary is changed ahead, and follows the new one", () => {
    const { ended, started } = changeAhead(salary, "2026-12-31", "new", {
      rule: { repeats: "month", every: 1, day: 5 },
      startsOn: "2027-01-05",
    })
    const items = open(ended, started)
    expect(moneyMonthOf("2026-12-01", "payday", items).start).toBe("2026-11-30")
    expect(moneyMonthOf("2027-01-20", "payday", items)).toMatchObject({
      start: "2027-01-05",
      end: "2027-02-04",
    })
  })
})

describe("the due date of each salary that came", () => {
  it("is known by its entry, for the main income only", () => {
    const paid = { result: "paid", date: "2026-11-30" } as const
    const states: ItemState[] = [
      {
        item: salary,
        settlements: [
          { ...paid, itemId: "salary", transactionId: "late" },
          { itemId: "salary", date: "2026-10-31", result: "skipped", transactionId: null },
        ],
      },
      { item: item(), settlements: [{ ...paid, itemId: "rent", transactionId: "rent paid" }] },
    ]
    expect(salariesDue(states)).toEqual(new Map([["late", "2026-11-30"]]))
  })
})

describe("the bills still to come", () => {
  const gym = item({
    id: "gym",
    label: "subscription",
    amount: 1_500_00,
    rule: { repeats: "week", every: 1 },
    startsOn: "2026-12-28",
  })
  const upTo = (until: `${number}-${number}-${number}`, ...items: ItemState["item"][]) =>
    billsToCome(open(...items), today, until)
  const rent = item({ startsOn: "2026-12-05" })

  it("are the open ones up to the last day, overdue ones included", () => {
    expect(upTo("2026-12-30", rent, gym)).toBe(23_500_00)
    expect(upTo("2027-01-04", rent, gym)).toBe(25_000_00)
    // The last day of the month is today, and the rent is due.
    expect(upTo(today, item({ startsOn: today }))).toBe(22_000_00)
    expect(upTo("2027-01-05", rent, gym)).toBe(47_000_00)
  })

  it("leave out income and money that only moves", () => {
    const sip = item({ entryKind: "move", label: "move", toAccountId: "savings" })
    expect(upTo("2027-01-31", salary, sip)).toBe(0)
  })

  it("are none in a month that is over", () => {
    expect(upTo("2026-12-24", rent)).toBe(0)
  })
})
