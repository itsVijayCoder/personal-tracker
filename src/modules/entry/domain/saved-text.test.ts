import { expect, it } from "vitest"
import type { MoneyLists } from "@/modules/money/domain"
import { formatAmount } from "@/shared/money"
import { entry } from "../../../../tests/fixtures/money"
import { snapshot } from "../../../../tests/fixtures/timeline"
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
    { id: "food", name: "Food", parentId: null, icon: "food" },
    { id: "lunch", name: "Lunch", parentId: "food", icon: "food" },
  ],
} as unknown as MoneyLists
const say = {
  amount: (amount: number) => formatAmount(amount, { sign: "₹", grouping: "indian" }),
  day: (date: string) => `the ${date.slice(8)}.${date.slice(5, 7)}`,
}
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
  goalId: null,
  goalChosen: false,
  payer: null,
  beforeCheck: false,
  toBeforeCheck: false,
  date: "2026-12-25",
  repeat: null,
  backOn: null,
  pays: null,
  notFor: [],
  openedFor: null,
  bills: {},
  isTrial: false,
  cancelUrl: "",
  editing: null,
} as const
const says = (change: object) =>
  savedText({ ...draft, keypad: keypadOf(570_00), ...change }, lists, {
    ...say,
    snapshot: snapshot(),
  })

it("says what became of an entry", () => {
  expect(says({})).toBe("₹570 saved to Food")
  expect(says({ categoryId: "food" })).toBe("₹570 saved to Food")
  expect(says({ mode: "in" })).toBe("₹570 added to Main bank")
  expect(says({ mode: "back" })).toBe("₹570 added to Main bank")
  expect(says({ editing: entry({ amount: 570_00 }) })).toBe("Entry changed")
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

it("says when something planned is due, and how often what was saved comes again", () => {
  const monthly = { unit: "month", every: 1 }
  expect(says({ date: "2027-01-03" })).toBe("Lunch added for the 03.01")
  expect(says({ date: "2027-01-03", note: "Feast", repeat: monthly })).toBe(
    "Feast added for the 03.01, then every month",
  )
  expect(says({ repeat: monthly })).toBe("₹570 saved to Food. Repeats every month")
  expect(says({ repeat: { unit: "year", every: 2 } })).toBe(
    "₹570 saved to Food. Repeats every 2 years",
  )
})
