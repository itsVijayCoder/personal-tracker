import { describe, expect, it } from "vitest"
import {
  accountRow,
  categoryRow,
  entryRow,
  idOf,
  personRow,
} from "../../../../tests/fixtures/lists"
import { digitsOf, isFound, searchFor } from "./entry-search"

const lists = {
  accounts: [accountRow("Everyday card"), accountRow("Cash"), personRow("Ravi")],
  categories: [
    categoryRow("Food"),
    categoryRow("Lunch", { parentId: idOf("Food") }),
    categoryRow("Fun"),
  ],
}
const lunch = entryRow("lunch", {
  note: "With Meena",
  accountId: idOf("Everyday card"),
  categoryId: idOf("Lunch"),
  amount: 1_570_00,
})
const finds = (text: string, entry = lunch, byAmount = true) =>
  isFound({ ...entry, goalId: null }, searchFor(text), { ...lists, byAmount })

describe("a search", () => {
  it.each([
    ["a part of the note", "meen"],
    ["capitals", "MEENA"],
    ["the smaller category", "lunch"],
    ["the category above it", "food"],
    ["the account", "everyday"],
    ["two words in different places", "card  lunch"],
    ["an amount", "570"],
    ["an amount as it is written", "₹1,570.00"],
    ["nothing but spaces", "  "],
  ])("finds by %s", (_, text) => {
    expect(finds(text)).toBe(true)
  })

  it.each([
    ["another word", "dinner"],
    ["a word beside one that is there", "lunch dinner"],
    ["an amount that is not there", "571"],
    ["%, which is no joker", "%"],
    ["_, which is no joker", "_"],
    ["a backslash", "\\"],
  ])("does not find by %s", (_, text) => {
    expect(finds(text)).toBe(false)
  })

  it("finds the characters that are jokers elsewhere as themselves", () => {
    const odd = { ...lunch, note: "50% off_x \\ ₹" }
    for (const text of ["%", "50%", "f_x", "\\", "_"]) expect(finds(text, odd)).toBe(true)
    expect(finds("5%f", odd)).toBe(false)
  })

  it("finds paise, and an amount never while amounts are hidden", () => {
    const odd = { ...lunch, amount: 99_05 }
    expect(digitsOf(99_05)).toBe("99.05")
    expect(finds("99.05", odd)).toBe(true)
    expect(finds("99", odd)).toBe(true)
    expect(finds("99", odd, false)).toBe(false)
    expect(finds("570", { ...lunch, note: "Bus 570" }, false)).toBe(true)
  })

  it("knows a refund by its word, and takes no other word for it", () => {
    const refund = { ...lunch, kind: "back" as const, categoryId: idOf("Food") }
    expect(finds("refund", refund)).toBe(true)
    expect(finds("ref", refund)).toBe(true)
    expect(finds("fun", refund)).toBe(false)
    expect(finds("refund")).toBe(false)
  })

  it("finds a transfer by either side", () => {
    const lent = entryRow("lent", {
      kind: "move",
      accountId: idOf("Cash"),
      toAccountId: idOf("Ravi"),
    })
    expect(finds("ravi", lent)).toBe(true)
    expect(finds("cash", lent)).toBe(true)
  })

  it("stays within a few words, however many are typed", () => {
    expect(searchFor("a b c d e f").map(({ key }) => key)).toEqual(["a", "b", "c", "d e f"])
    expect(searchFor("\u200b")).toEqual([])
  })
})
