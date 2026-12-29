import { describe, expect, it } from "vitest"
import { itemRow, personRow } from "../../../../tests/fixtures/lists"
import type { ItemState } from "./item"
import { paidSooner, payingBack } from "./paying-back"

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

describe("what is planned once with somebody, once less is open than before", () => {
  const plan = (name: string, startsOn: `${number}-${number}-${number}`, amount: number) => {
    const state = planned("bank", "Ravi", startsOn)
    return { ...state, item: { ...state.item, id: name, name, amount } }
  }
  const [first, second, more] = [
    plan("first", "2027-01-05", 1_500_00),
    plan("second", "2027-02-05", 1_500_00),
    plan("more", "2027-03-05", 2_000_00),
  ]
  const account = { id: "Ravi", name: personRow("Ravi").name, holder: "person" } as const
  const holding = (balance: number, items: readonly ItemState[]) => ({
    ...{ accounts: [{ account, balance }], items, today },
  })
  const left = (open: number, now: number, items = [first, second, more], then = items) =>
    paidSooner(holding(open, items), holding(now, then)).map(({ item, pays }) => [item.name, pays])

  it("goes down to what is left, by its days", () => {
    expect(left(-3_000_00, -2_000_00)).toEqual([["second", 500_00]])
    expect(left(-3_000_00, -1_000_00)).toEqual([
      ["first", 1_000_00],
      ["second", 0],
    ])
  })

  it("is nothing once nothing is open, or it is the other way round", () => {
    const none = [
      ["first", 0],
      ["second", 0],
    ]
    expect(left(-3_000_00, 0)).toEqual(none)
    expect(left(-3_000_00, 500_00)).toEqual(none)
  })

  it("stays when as much is open as before, or more", () => {
    expect(left(-3_000_00, -3_000_00)).toEqual([])
    expect(left(-3_000_00, -9_000_00)).toEqual([])
    expect(left(0, -1_00)).toEqual([])
  })

  it("does not take what lends more for a payment, also not when the last one is paid", () => {
    expect(left(-3_000_00, 0, [first, second, more], [more])).toEqual([])
  })
})
