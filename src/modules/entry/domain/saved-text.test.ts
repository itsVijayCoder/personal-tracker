import { expect, it } from "vitest"
import type { MoneyLists } from "@/modules/money/domain"
import { formatAmount } from "@/shared/money"
import { emptyKeypad, keypadOf, savedText } from "."

const lists = {
  accounts: [{ id: "bank", name: "Main bank" }],
  categories: [
    { id: "food", name: "Food", parentId: null },
    { id: "lunch", name: "Lunch", parentId: "food" },
  ],
} as unknown as MoneyLists
const write = (amount: number) => formatAmount(amount, { sign: "₹", grouping: "indian" })
const draft = {
  id: "new",
  mode: "out",
  keypad: emptyKeypad,
  note: "",
  noteChoseCategory: false,
  categoryId: "lunch",
  accountId: "bank",
  accountChosen: false,
  toAccountId: null,
  payer: null,
  date: "2026-12-25",
  repeat: null,
  editing: null,
} as const
const says = (change: object) =>
  savedText({ ...draft, keypad: keypadOf(570_00), ...change }, lists, write)

it("says what became of an entry", () => {
  expect(says({})).toBe("₹570 saved to Food")
  expect(says({ categoryId: "food" })).toBe("₹570 saved to Food")
  expect(says({ mode: "in" })).toBe("₹570 added to Main bank")
  expect(says({ mode: "back" })).toBe("₹570 added to Main bank")
  expect(says({ editing: {} })).toBe("Entry changed")
})
