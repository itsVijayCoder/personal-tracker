import { describe, expect, it } from "vitest"
import { bank, savings } from "../../../../tests/fixtures/money"
import { holds, item, once, open, salary, snapshot } from "../../../../tests/fixtures/timeline"
import type { ItemState } from "./item"
import { monthlyTotal, repeatingIn } from "./repeating"
import type { MoneySnapshot } from "./snapshot"

/* Christmas Day 2026. Rent is due on the 5th. */

const details = { version: 1, tracksUse: false, cancelUrl: null, uses: [] }
const having = (...items: readonly ItemState[]): MoneySnapshot =>
  snapshot({
    accounts: [holds(bank, 38_400_00), holds(savings, 50_000_00)],
    items,
    details: Object.fromEntries(items.map((state) => [state.item.id, details])),
  })
const [paid] = open(item({ startsOn: "2027-01-05" }))
const next = (...items: readonly ItemState[]) =>
  repeatingIn(having(...items)).map((one) => ({
    name: one.item.name,
    amount: one.next.item.amount,
    due: one.next.due,
    waits: one.next.waits,
    changes: one.changesOn,
    goesOn: one.goesOn,
  }))

describe("repeatingIn", () => {
  it("lists what goes on, the next date first", () => {
    const insurance = once("2027-08-08", { id: "insurance", seriesId: "insurance", name: "Bike" })
    const all = having(...open(insurance, salary(), item({ startsOn: "2027-01-05" })))
    expect(repeatingIn(all).map(({ item: { name } }) => name)).toEqual(["Salary", "Rent", "Bike"])
    expect(repeatingIn(all)[0]?.details).toEqual(details)
  })

  it("leaves out what is over, and the payment of a loan, which belongs to the loan", () => {
    const over = item({ startsOn: "2026-06-05", endsOn: "2026-06-10" })
    const settlements = [
      { itemId: "rent", date: "2026-06-05", result: "paid", transactionId: "one" },
    ] as const
    expect(next({ item: over, settlements }, ...open(item({ id: "emi", label: "loan" })))).toEqual(
      [],
    )
  })

  it("goes on as what was moved to an earlier day, though the row before it is still known", () => {
    const back = {
      name: "Back",
      seriesId: "back",
      entryKind: "move",
      toAccountId: "savings",
    } as const
    const before = once("2026-12-29", { ...back, id: "back", endsOn: "2026-12-25" })
    const after = once("2026-12-27", { ...back, id: "back 2" })
    for (const items of [open(before, after), open(after, before)]) {
      expect(repeatingIn(having(...items))).toMatchObject([
        {
          item: { id: "back 2" },
          next: { due: "2026-12-27" },
          changesOn: "2026-12-27",
          goesOn: true,
        },
      ])
    }
  })

  it("goes on as what was moved to a day before one that was paid early and is over", () => {
    const back = { seriesId: "back", entryKind: "move", toAccountId: "savings" } as const
    const over = item({ ...back, id: "back", startsOn: "2026-12-29", endsOn: "2026-12-29" })
    const after = once("2026-12-27", { ...back, id: "back 2" })
    const paidEarly = {
      itemId: "back",
      date: "2026-12-29",
      result: "paid",
      transactionId: "a",
    } as const
    const items = [...open(after), { item: over, settlements: [paidEarly] }]
    expect(repeatingIn(having(...items))).toMatchObject([
      { item: { id: "back 2" }, next: { due: "2026-12-27" }, goesOn: true },
    ])
  })

  it("is one line for a series, though a new price begins with its next date", () => {
    const before = item({ startsOn: "2026-12-05", endsOn: "2027-01-04" })
    const after = item({ id: "rent 2", startsOn: "2027-01-05", amount: 24_000_00 })
    const reopened = [
      { itemId: "rent", date: "2026-12-05", result: "reopened", transactionId: null },
    ] as const
    // The old date still waits, at the old price. A change is one of what goes on.
    const all = having({ item: before, settlements: reopened }, ...open(after))
    expect(repeatingIn(all)).toMatchObject([
      {
        item: { id: "rent 2" },
        next: { item: { id: "rent" }, due: "2026-12-05", waits: true },
        changesOn: "2027-01-05",
      },
    ])
  })

  it("changes after all that is settled, and the day that is open before it comes first", () => {
    const settled = { itemId: "rent", result: "paid", transactionId: "one" } as const
    const state = {
      item: item({ startsOn: "2027-01-05" }),
      settlements: [{ ...settled, date: "2027-02-05" }],
    } as const
    expect(next(state)).toMatchObject([{ due: "2027-01-05", changes: "2027-03-05" }])
  })

  it("says what waits for a person: income that is due, and what was said not to be paid", () => {
    expect(next(...open(salary({ startsOn: "2026-12-25", rule: { repeats: "once" } })))).toEqual([
      {
        ...{ name: "Salary", amount: 80_000_00, due: "2026-12-25" },
        ...{ waits: true, changes: "2026-12-25", goesOn: false },
      },
    ])
    // The job takes this one as paid tomorrow.
    expect(next(...open(once("2026-12-25")))).toMatchObject([{ waits: false }])
  })

  it("has nothing left to change once only an old date waits", () => {
    const settlements = [
      { itemId: "once", date: "2026-12-20", result: "reopened", transactionId: null },
    ] as const
    const state = { item: once("2026-12-20", { id: "once", seriesId: "once" }), settlements }
    expect(next(state)).toMatchObject([
      { due: "2026-12-20", waits: true, changes: null, goesOn: false },
    ])
  })

  it("leaves out what was only just added on this device, and has no version yet", () => {
    expect(paid).toBeDefined()
    expect(repeatingIn(snapshot({ items: paid === undefined ? [] : [paid] }))).toEqual([])
  })
})

describe("monthlyTotal", () => {
  it("counts a yearly price as one twelfth", () => {
    const monthly = item({ id: "a", seriesId: "a", amount: 649_00, startsOn: "2027-01-09" })
    const yearly = item({
      ...{ id: "b", seriesId: "b", amount: 1_499_00, startsOn: "2027-08-08" },
      rule: { repeats: "year", every: 1, day: 8 },
    })
    // 649 + 1,499 / 12, to the paisa.
    expect(monthlyTotal(repeatingIn(having(...open(monthly, yearly))))).toBe(773_92)
  })
})
