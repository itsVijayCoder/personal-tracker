import { describe, expect, it } from "vitest"
import { itemRow } from "../../../../tests/fixtures/lists"
import type { ItemState } from "./item"
import { leftOfPlans, payingBack, type Payment, type Plan, tooMuchText } from "./paying-back"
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

describe("what is left of the plans with a person", () => {
  const person = { id: "Ravi", name: "Ravi", holder: "person" } as const
  const goes = { accountId: "bank", toAccountId: "Ravi" }
  /** Said at 10 and at 20, so what is paid at 15 is only of the first. */
  const first: Plan = {
    ...{
      ...goes,
      id: "first",
      seriesId: "first",
      amount: 1_500_00,
      startsOn: "2027-01-05",
      since: 10,
      until: null,
    },
  }
  const second: Plan = {
    ...first,
    id: "second",
    seriesId: "second",
    startsOn: "2027-02-05",
    since: 20,
  }
  const paid = (amount: number, since = 30, change: Partial<Payment> = {}): Payment => ({
    ...{ ...goes, id: `paid at ${String(since)}`, kind: "move", amount, since, on: today },
    ...change,
  })
  const facts = (balance: number, plans: readonly Plan[], payments: readonly Payment[] = []) => {
    const accounts = [{ account: person, balance }] as unknown as MoneySnapshot["accounts"]
    return { accounts, plans, payments }
  }
  const left = (...given: Parameters<typeof facts>) =>
    Object.fromEntries(Array.from(leftOfPlans(facts(...given)), ([id, one]) => [id, one.left]))

  it("is the amount less what was paid since it was said, the earliest day first", () => {
    const plans = [second, first]
    expect(left(-3_000_00, plans)).toEqual({ first: 1_500_00, second: 1_500_00 })
    expect(left(-2_000_00, plans, [paid(1_000_00)])).toEqual({ first: 500_00, second: 1_500_00 })
    expect(left(-1_000_00, plans, [paid(2_000_00)])).toEqual({ first: 0, second: 1_000_00 })
    // What was paid before one was said is not of it, also when the other needs no more.
    expect(left(-9_000_00, plans, [paid(2_000_00, 15)])).toEqual({ first: 0, second: 1_500_00 })
    expect(left(-9_000_00, plans, [paid(2_000_00, 10)])).toEqual({
      ...{ first: 1_500_00, second: 1_500_00 },
    })
  })

  it("goes to the one that was said first on the same day", () => {
    const twin = { ...second, startsOn: first.startsOn }
    expect(left(-2_000_00, [twin, first], [paid(1_000_00)])).toEqual({
      ...{ first: 500_00, second: 1_500_00 },
    })
  })

  it("is never more than is open, and the latest gives way first", () => {
    expect(left(-2_000_00, [first, second])).toEqual({ first: 1_500_00, second: 500_00 })
    expect(left(-1_000_00, [first, second])).toEqual({ first: 1_000_00, second: 0 })
    expect(left(0, [first])).toEqual({ first: 0 })
    expect(left(500_00, [first])).toEqual({ first: 0 })
  })

  it("does not grow by what is borrowed anew", () => {
    expect(left(-9_000_00, [first], [paid(1_000_00)])).toEqual({ first: 500_00 })
  })

  it("counts what the other way does as nothing, and an expense of theirs as paid", () => {
    const back = { accountId: "Ravi", toAccountId: "bank" }
    expect(left(-3_000_00, [first], [paid(1_000_00, 30, back)])).toEqual({ first: 1_500_00 })
    const even = { kind: "in", accountId: "Ravi", toAccountId: null } as const
    expect(left(-3_000_00, [first], [paid(1_000_00, 30, even)])).toEqual({ first: 500_00 })
  })

  it("leaves what was paid of one that ended with that one", () => {
    const ended = { ...first, until: 40 }
    expect(left(-3_000_00, [ended, second], [paid(1_000_00)])).toEqual({
      ...{ first: 0, second: 1_500_00 },
    })
    expect(left(-3_000_00, [ended, second], [paid(1_000_00, 41)])).toEqual({
      ...{ first: 0, second: 500_00 },
    })
  })

  it("says when a part of it was paid last", () => {
    const payments = [paid(100_00, 31, { on: "2026-12-30" }), paid(100_00, 30)]
    const all = leftOfPlans(facts(-3_000_00, [first, second], payments))
    expect(all.get("first")).toEqual({ paid: 200_00, left: 1_300_00, lastPaid: "2026-12-30" })
    expect(all.get("second")?.lastPaid).toBeNull()
  })

  const state = ({ id, startsOn, amount, since }: Plan): ItemState => {
    const { item } = planned("bank", "Ravi", startsOn)
    return { item: { ...item, id, name: id, amount, since }, settlements: [] }
  }
  const write = (amount: number) => `₹${String(amount / 100)}`
  const tooMuch = (balance: number, plans: readonly Plan[], amount: number, change = {}) => {
    const { item } = state({ ...first, id: "new", amount })
    const items = plans.map(state)
    return tooMuchText({ ...facts(balance, plans), items }, { ...item, ...change }, write)
  }

  it("is planned for no more than has no day yet", () => {
    expect(tooMuch(-3_000_00, [], 3_000_00)).toBeNull()
    expect(tooMuch(-3_000_00, [], 3_000_01)).toBe("₹3000 is open with Ravi")
    expect(tooMuch(-3_000_00, [first], 1_500_00)).toBeNull()
    expect(tooMuch(-3_000_00, [first], 1_600_00)).toBe("₹1500 with Ravi has no day yet")
    expect(tooMuch(-3_000_00, [first, second], 1)).toBe("All that is open with Ravi is planned")
  })

  it("is only what happens once and brings it closer to nothing", () => {
    expect(tooMuch(3_000_00, [], 9_000_00)).toBeNull()
    expect(tooMuch(0, [], 9_000_00)).toBeNull()
    const monthly = { rule: { repeats: "month", every: 1, day: 5 } }
    expect(tooMuch(-3_000_00, [], 9_000_00, monthly)).toBeNull()
  })
})
