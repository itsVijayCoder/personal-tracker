import { describe, expect, it } from "vitest"
import { itemRow } from "../../../../tests/fixtures/lists"
import { payingBack } from "./paying-back"

const today = "2026-12-25"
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
