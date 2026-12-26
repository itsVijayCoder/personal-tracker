import { expect, it } from "vitest"
import type { MoneyLists } from "@/modules/money/domain"
import { formatAmount } from "@/shared/money"
import { emptyKeypad, keypadOf, savedText } from "."

const lists = {
  accounts: [
    { id: "bank", name: "Main bank", holder: "me", behaviour: "spend", cash: false },
    { id: "cash", name: "Cash", holder: "me", behaviour: "spend", cash: true },
    { id: "card", name: "Everyday card", holder: "me", behaviour: "card", cash: false },
    { id: "savings", name: "Savings", holder: "me", behaviour: "aside", cash: false },
    { id: "loan", name: "Bike loan", holder: "me", behaviour: "loan", cash: false },
  ],
  people: [{ id: "ravi", name: "Ravi", holder: "person" }],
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
  filled: false,
  paysOff: null,
  note: "",
  noteChoseCategory: false,
  categoryId: "lunch",
  accountId: "bank",
  accountChosen: false,
  toAccountId: null,
  payer: null,
  beforeCheck: false,
  toBeforeCheck: false,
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

it.each([
  ["bank", "card", "Everyday card bill paid"],
  ["bank", "cash", "Cash withdrawn"],
  ["bank", "savings", "To Savings"],
  ["savings", "bank", "From Savings"],
  ["bank", "loan", "Bike loan payment"],
  ["bank", "ravi", "Lent to Ravi"],
  ["ravi", "bank", "From Ravi"],
])("names a transfer from %s to %s", (accountId, toAccountId, name) => {
  expect(says({ mode: "move", categoryId: null, accountId, toAccountId })).toBe(
    `₹570 moved. ${name}`,
  )
})

it("says who gives it back", () => {
  expect(says({ payer: { personId: "ravi" } })).toBe("₹570 to get back from Ravi")
})
