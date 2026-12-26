import { describe, expect, it } from "vitest"
import { itemInput } from "."

const uuid = "00000000-0000-4000-8000-000000000001"
const sent = {
  id: uuid,
  version: 0,
  entryKind: "out",
  label: "subscription",
  accountId: uuid,
  toAccountId: null,
  name: " Music ",
  amount: 119_00,
  categoryId: uuid,
  rule: { repeats: "month", every: 1, day: 31 },
  startsOn: "2027-01-31",
  isMainIncome: false,
  trialEnds: null,
  tracksUse: true,
  cancelUrl: "https://example.com/cancel",
}
const accepts = (change: object) => itemInput.safeParse({ ...sent, ...change }).success

it("an item is taken as a form sends it", () => {
  expect(itemInput.parse(sent)).toEqual({ ...sent, name: "Music" })
})

describe("what a form cannot send", () => {
  it.each([
    ["a link to cancel that is not https", { cancelUrl: "http://example.com" }],
    ["a link that runs something", { cancelUrl: "javascript:alert(1)" }],
    ["a bill that is income", { entryKind: "in", label: "bill" }],
    ["income that is an expense", { label: "income" }],
    ["the payment of a loan, which belongs to its account", { label: "loan" }],
    ["a transfer without a target", { entryKind: "move", label: "move" }],
    ["an expense with a target", { toAccountId: uuid.replace("1", "2") }],
    ["a main income that is spent", { isMainIncome: true }],
    ["one that repeats every zero months", { rule: { repeats: "month", every: 0, day: 31 } }],
    ["a first day that is not one of its days", { startsOn: "2027-01-30" }],
    ["no name", { name: " " }],
    ["no amount", { amount: 0 }],
  ])("%s", (_, change) => {
    expect(accepts(change)).toBe(false)
  })
})

it("a day that a month lacks falls on its last day", () => {
  expect(accepts({ startsOn: "2027-02-28" })).toBe(true)
  expect(accepts({ rule: { repeats: "year", every: 1, day: 29 }, startsOn: "2027-02-28" })).toBe(
    true,
  )
})
it("a main income repeats", () => {
  const income = { entryKind: "in", label: "income", isMainIncome: true }
  expect(accepts(income)).toBe(true)
  expect(accepts({ ...income, rule: { repeats: "once" } })).toBe(false)
})
