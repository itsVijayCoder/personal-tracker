import { describe, expect, it } from "vitest"
import { itemRow, personRow } from "../../../../tests/fixtures/lists"
import type { DateKey } from "@/shared/date"
import type { ItemState } from "./item"
import { paidOff, payingBack, paysBackIn, withPaidBack } from "./paying-back"
import type { MoneySnapshot } from "./snapshot"

const today = "2026-12-25" as const
const planned = (from: string, to: string, startsOn: `${number}-${number}-${number}`) => ({
  item: itemRow(`${from} to ${to}`, {
    ...{ entryKind: "move", label: "move", accountId: from, toAccountId: to },
    ...{ startsOn, rule: { repeats: "once" } },
  }),
  settlements: [],
})
const items = [
  planned("Ravi", "bank", "2027-01-05"),
  planned("bank", "Ravi", "2027-01-02"),
  planned("Ravi", "cash", "2026-12-20"),
  planned("Meena", "bank", "2027-01-01"),
]
const names = (id: string, balance: number) =>
  payingBack({ items, today }, { id, balance }).map(({ item, due }) => [item.name, due])

describe("what is planned to pay somebody back", () => {
  it("is what they pay while they owe you, the first day first", () => {
    expect(names("Ravi", 1_000_00)).toEqual([
      ["Ravi to cash", "2026-12-20"],
      ["Ravi to bank", "2027-01-05"],
    ])
  })

  it("is what you pay while you owe them", () => {
    expect(names("Ravi", -1_000_00)).toEqual([["bank to Ravi", "2027-01-02"]])
  })
})

describe("what is planned to pay back all that was open", () => {
  const plan = (
    name: string,
    startsOn: DateKey,
    amount: number,
    {
      settlements = [],
      ...change
    }: Partial<ItemState["item"]> & Pick<Partial<ItemState>, "settlements"> = {},
  ): ItemState => {
    const { item } = planned("bank", "Ravi", startsOn)
    return { item: { ...item, id: name, name, amount, paysBack: amount, ...change }, settlements }
  }
  const first = plan("first", "2027-01-05", 1_500_00)
  const second = plan("second", "2027-02-05", 1_500_00)
  const account = { id: "Ravi", name: personRow("Ravi").name, holder: "person" } as const
  const holding = (balance: number, items: readonly ItemState[]) =>
    ({ accounts: [{ account, balance }], items, today }) as unknown as MoneySnapshot
  const left = (balance: number, items = [second, first]) =>
    Object.fromEntries(
      withPaidBack(holding(balance, items)).items.map(({ item }) => [item.name, item.amount]),
    )

  it("goes down to what is left, by its days", () => {
    expect(left(-3_000_00)).toEqual({ first: 1_500_00, second: 1_500_00 })
    expect(left(-2_000_00)).toEqual({ first: 1_500_00, second: 500_00 })
    expect(left(-1_000_00)).toEqual({ first: 1_000_00, second: 0 })
  })

  it("is never more than was planned, also when more is open now", () => {
    expect(left(-9_000_00)).toEqual({ first: 1_500_00, second: 1_500_00 })
  })

  it("is nothing once nothing is open, or it is the other way round", () => {
    expect(left(0)).toEqual({ first: 0, second: 0 })
    expect(left(500_00)).toEqual({ first: 0, second: 0 })
  })

  it("comes back as it was planned, from what it was worked out to before", () => {
    const none = withPaidBack(holding(0, [first, second]))
    expect(left(-3_000_00, [...none.items])).toEqual({ first: 1_500_00, second: 1_500_00 })
  })

  it("leaves out what is settled, which takes nothing from the others", () => {
    const paid = {
      itemId: "first",
      date: "2027-01-05",
      result: "paid",
      transactionId: "x",
    } as const
    const done = plan("first", "2027-01-05", 1_500_00, { settlements: [paid] })
    expect(left(-1_500_00, [done, second])).toEqual({ first: 1_500_00, second: 1_500_00 })
  })

  it("leaves alone what was planned for something else", () => {
    expect(left(0, [plan("more", "2027-03-05", 2_000_00, { paysBack: null })])).toEqual({
      more: 2_000_00,
    })
  })

  it("is known from what is open and what else is planned", () => {
    const next = plan("next", "2027-03-05", 1_000_00).item
    expect(paysBackIn(holding(-1_000_00, []), next)).toBe(1_000_00)
    expect(paysBackIn(holding(-2_500_00, [first]), next)).toBe(1_000_00)
    // It lends more, there is nothing to pay back, or it is owed the other way round.
    expect(paysBackIn(holding(-999_00, []), next)).toBeNull()
    expect(paysBackIn(holding(-2_000_00, [first]), next)).toBeNull()
    expect(paysBackIn(holding(0, []), next)).toBeNull()
    expect(paysBackIn(holding(1_000_00, []), next)).toBeNull()
    const monthly = { ...next, rule: { repeats: "month", every: 1, day: 5 } } as const
    expect(paysBackIn(holding(-1_000_00, []), monthly)).toBeNull()
  })

  it("is over with its days once nothing is left", () => {
    const late = plan("late", "2026-12-20", 700_00)
    expect(paidOff(withPaidBack(holding(0, [late, first])))).toMatchObject([
      { item: { id: "late" }, waiting: ["2026-12-20"], next: null },
      { item: { id: "first" }, waiting: [], next: "2027-01-05" },
    ])
    expect(paidOff(withPaidBack(holding(-2_200_00, [late, first])))).toEqual([])
  })
})
