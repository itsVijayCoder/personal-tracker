import { describe, expect, it } from "vitest"
import { entryRow } from "../../../../tests/fixtures/lists"
import { daysOf, entriesInput, placeText, spentIn } from "./entry-page"
import type { SeenEntry } from "./entry"

const entry = (name: string, change: Parameters<typeof entryRow>[1]): SeenEntry => ({
  ...entryRow(name, change),
  goalId: null,
})

describe("a place in the list", () => {
  it("comes back as it was written", () => {
    const { date, enteredAt, id } = entry("a", { enteredAt: 1_766_633_400_000 })
    expect(entriesInput.parse({ after: placeText({ date, enteredAt, id }) }).after).toEqual({
      date,
      enteredAt,
      id,
    })
  })

  it.each(["", "2026-12-25", "2026-02-30/1/x", "today/1/2", "2026-12-25/x/y"])(
    "is refused as %s",
    (after) => {
      expect(entriesInput.safeParse({ after }).success).toBe(false)
    },
  )
})

describe("the days of a list", () => {
  const list = [
    entry("tea", { date: "2026-12-25", amount: 30_00 }),
    entry("lunch", { date: "2026-12-25", amount: 220_00 }),
    entry("salary", { date: "2026-12-24", kind: "in", amount: 9_000_00 }),
    entry("back", { date: "2026-12-24", kind: "back", amount: 100_00 }),
    entry("films", { date: "2026-12-24", amount: 649_00 }),
    entry("moved", { date: "2026-12-24", kind: "move", amount: 5_000_00 }),
  ]

  it("add up what was spent, less what came back, and what came in", () => {
    expect(daysOf(list, true).map(({ date, sums }) => [date, sums])).toEqual([
      ["2026-12-25", { spent: 250_00, cameIn: 0 }],
      ["2026-12-24", { spent: 549_00, cameIn: 9_000_00 }],
    ])
    expect(spentIn(list)).toBe(799_00)
  })

  it("give no sum for a day that may go on", () => {
    expect(daysOf(list, false).map(({ sums }) => sums === null)).toEqual([false, true])
  })

  it("hold an entry once that came with two pages", () => {
    const [first] = list
    if (first === undefined) throw new Error("no entry")
    expect(daysOf([...list, first], true).flatMap(({ entries }) => entries)).toHaveLength(6)
  })
})
