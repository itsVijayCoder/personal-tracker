import { describe, expect, it } from "vitest"
import { countsAfter } from "."
import { entryFrom, entryInput } from "./entry-input"
import { check, entry } from "../../../../tests/fixtures/money"

const id = "00000000-0000-4000-8000-000000000001"
const lunch = {
  id,
  version: 0,
  kind: "out",
  accountId: id,
  toAccountId: null,
  amount: 570_00,
  date: "2026-12-25",
  note: "",
  categoryId: id,
  beforeCheck: false,
  toBeforeCheck: false,
}
const problem = (change: object) =>
  entryInput.safeParse({ ...lunch, ...change }).error?.issues.map(({ message }) => message)

describe("what a request may say of an entry", () => {
  it("takes the smallest and the largest amount", () => {
    expect(problem({ amount: 1_00 })).toBeUndefined()
    expect(problem({ amount: 1_00_00_000_00 })).toBeUndefined()
  })

  it.each([
    [0, "Use ₹1 or more."],
    [99, "Use ₹1 or more."],
    [-570_00, "Use ₹1 or more."],
    [1_00_00_000_01, "Use ₹1,00,00,000 or less."],
  ])("refuses %i paise", (amount, message) => {
    expect(problem({ amount })).toEqual([message])
  })

  it("takes the last paise of a debt, which nobody types", () => {
    expect(problem({ amount: 50, fills: id })).toBeUndefined()
    expect(problem({ amount: 0, fills: id })).toEqual(["Use ₹1 or more."])
  })

  it.each([
    ["half a paisa", { amount: 100.5 }],
    ["a day that does not exist", { date: "2026-02-30" }],
    ["a kind that does not exist", { kind: "gift" }],
    ["an expense that reaches an account", { toAccountId: id }],
    ["something that nobody asked for", { assumed: true }],
  ])("refuses %s", (_, change) => {
    expect(problem(change)).toHaveLength(1)
  })

  it("keeps a note on one line, and to a length that a list can show", () => {
    expect(entryInput.parse({ ...lunch, note: " Tea \n and  cake " }).note).toBe("Tea and cake")
    expect(problem({ note: "a".repeat(120) })).toBeUndefined()
    expect(problem({ note: "a".repeat(121) })).toEqual(["Use 120 letters at most."])
  })
})

describe("an entry that was typed before a check of its day, and is changed after it", () => {
  const today = "2026-12-25"
  const checked = (accountId: string) =>
    check({ accountId, amount: 5_000_00, date: today, checkedAt: 100 })
  const known = { now: 200, checksOf: (id: string) => [checked(id)] }
  const typed = entry({
    accountId: "bank",
    kind: "move",
    toAccountId: "cash",
    date: today,
    enteredAt: 50,
  })
  const change = (to: object, answers = {}, about = known) => {
    const { id: own, kind, accountId, toAccountId, amount, date, note, categoryId } = typed
    const form = {
      id: own,
      version: 1,
      kind,
      accountId,
      toAccountId,
      amount,
      date,
      note,
      categoryId,
    }
    const flags = { beforeCheck: false, toBeforeCheck: false }
    return entryFrom({ ...form, ...flags, ...to, ...answers }, typed, about)
  }
  const counts = (one: ReturnType<typeof change>, ...accounts: string[]) =>
    accounts.map((account) => countsAfter(checked(account), one))

  it("stays in both figures while it stays where it was", () => {
    const after = change({ amount: 1_00, note: "Less" })
    expect(after.enteredAt).toBe(50)
    expect(counts(after, "bank", "cash")).toEqual([false, false])
  })

  it("counts in the account that it moves to, and stays in the figure of the other", () => {
    const after = change({ toAccountId: "savings" })
    expect(counts(after, "bank", "savings")).toEqual([false, true])
    expect(counts(change({ accountId: "savings" }), "savings", "cash")).toEqual([true, false])
  })

  it("stays in an older figure too, whatever was checked since", () => {
    const later = { ...checked("cash"), date: "2026-12-30", checkedAt: 150 } as const
    const checksOf = (id: string) => [later, checked(id)]
    const after = change({ accountId: "savings" }, {}, { ...known, checksOf })
    expect(counts(after, "savings", "cash")).toEqual([true, false])
  })

  it("does not count there when somebody says that the figure held it", () => {
    const after = change({ toAccountId: "savings" }, { toBeforeCheck: true })
    expect(counts(after, "bank", "savings")).toEqual([false, false])
  })

  it("counts in both when it comes from another day", () => {
    const early = { ...typed, date: "2026-12-24" as const }
    const { id: own, kind, accountId, toAccountId, amount, note, categoryId } = early
    const form = { id: own, version: 1, kind, accountId, toAccountId, amount, note, categoryId }
    const flags = { beforeCheck: false, toBeforeCheck: false }
    const after = entryFrom({ ...form, ...flags, date: today }, early, known)
    expect(counts(after, "bank", "cash")).toEqual([true, true])
  })
})
