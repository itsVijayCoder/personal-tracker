import { describe, expect, it } from "vitest"
import { entryInput } from "./entry-input"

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
