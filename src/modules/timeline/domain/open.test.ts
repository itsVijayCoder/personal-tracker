import { describe, expect, it } from "vitest"
import { item } from "../../../../tests/fixtures/timeline"
import { type Item, mustBeConfirmed, openOccurrences, type Settlement, takenAsPaid } from "."

const today = "2026-12-25"
const inThirtyDays = "2027-01-24"
const accounts = {
  counts: (accountId: string) => ["bank", "second", "cash"].includes(accountId),
  isPerson: (accountId: string) => ["ravi", "meena"].includes(accountId),
}

/** The internet bill of the 22nd, since October. */
const internet = (change: Partial<Item> = {}) =>
  item({
    id: "internet",
    rule: { repeats: "month", every: 1, day: 22 },
    startsOn: "2026-10-22",
    ...change,
  })
const settled = (date: Settlement["date"], result: Settlement["result"]): Settlement => ({
  itemId: "internet",
  date,
  result,
  transactionId: null,
})
const october = settled("2026-10-22", "paid")
const november = settled("2026-11-22", "paid")

describe("what is still open", () => {
  const open = (...settlements: Settlement[]) =>
    openOccurrences({ item: internet(), settlements }, today, inThirtyDays)

  it("an overdue bill is dated today", () => {
    expect(open(october, november)).toEqual([
      { due: "2026-12-22", on: "2026-12-25", reopened: false },
      { due: "2027-01-22", on: "2027-01-22", reopened: false },
    ])
  })

  it("a bill of today is dated today", () => {
    const state = { item: internet({ startsOn: "2026-12-22" }), settlements: [] }
    expect(openOccurrences(state, "2026-12-22", "2026-12-31")).toEqual([
      { due: "2026-12-22", on: "2026-12-22", reopened: false },
    ])
  })

  it("a paid date is over, also when it was paid early", () => {
    expect(open(october, november, settled("2026-12-22", "paid")).map(({ due }) => due)).toEqual([
      "2027-01-22",
    ])
    const early = settled("2027-01-22", "paid")
    expect(open(october, november, settled("2026-12-22", "paid"), early)).toEqual([])
  })

  it("a skipped date never returns", () => {
    const skipped = settled("2026-12-22", "skipped")
    expect(open(october, november, skipped).map(({ due }) => due)).toEqual(["2027-01-22"])
    const state = { item: internet(), settlements: [october, november, skipped] }
    const later = openOccurrences(state, "2027-06-01", "2027-06-01")
    expect(later.map(({ due }) => due)).not.toContain("2026-12-22")
  })

  it("a reopened date is open again", () => {
    expect(open(october, november, settled("2026-12-22", "reopened"))[0]).toEqual({
      due: "2026-12-22",
      on: "2026-12-25",
      reopened: true,
    })
  })

  it("what the item no longer covers is not open", () => {
    const state = { item: internet({ endsOn: "2026-12-21" }), settlements: [october, november] }
    expect(openOccurrences(state, today, inThirtyDays)).toEqual([])
  })
})

describe("what only a person can confirm", () => {
  it.each<[string, Partial<Item>, boolean]>([
    ["a bill", { entryKind: "out" }, false],
    ["income", { entryKind: "in" }, true],
    ["income into savings", { entryKind: "in", accountId: "savings" }, true],
    ["a friend paying back", { entryKind: "move", accountId: "ravi", toAccountId: "bank" }, true],
    [
      "a friend paying into savings",
      { entryKind: "move", accountId: "ravi", toAccountId: "savings" },
      true,
    ],
    ["a friend paying a loan", { entryKind: "move", accountId: "ravi", toAccountId: "loan" }, true],
    ["paying a friend back", { entryKind: "move", accountId: "bank", toAccountId: "ravi" }, false],
    [
      "money coming out of savings",
      { entryKind: "move", accountId: "savings", toAccountId: "bank" },
      true,
    ],
    ["money into savings", { entryKind: "move", toAccountId: "savings" }, false],
    ["a loan payment", { entryKind: "move", toAccountId: "loan" }, false],
    ["money between two banks", { entryKind: "move", toAccountId: "second" }, false],
    [
      "money between two that do not count",
      { entryKind: "move", accountId: "savings", toAccountId: "deposit" },
      false,
    ],
  ])("%s", (_name, change, expected) => {
    expect(mustBeConfirmed(item(change), accounts)).toBe(expected)
  })
})

describe("what time settles by itself", () => {
  const taken = (change: Partial<Item>, settlements: Settlement[]) =>
    takenAsPaid({ item: internet(change), settlements }, accounts, today)

  it("an open bill, from the day after it was due", () => {
    expect(taken({}, [october, november])).toEqual(["2026-12-22"])
    const state = { item: internet(), settlements: [october, november] }
    expect(takenAsPaid(state, accounts, "2026-12-22")).toEqual([])
    expect(takenAsPaid(state, accounts, "2026-12-23")).toEqual(["2026-12-22"])
  })

  it("every date that was missed, oldest first", () => {
    expect(taken({}, [])).toEqual(["2026-10-22", "2026-11-22", "2026-12-22"])
  })

  it("nothing that was paid, skipped or reopened", () => {
    const rest = [october, settled("2026-11-22", "skipped"), settled("2026-12-22", "reopened")]
    expect(taken({}, rest)).toEqual([])
  })

  it("income is never settled by time", () => {
    expect(taken({ entryKind: "in" }, [])).toEqual([])
    expect(taken({ entryKind: "move", accountId: "ravi", toAccountId: "bank" }, [])).toEqual([])
  })
})
