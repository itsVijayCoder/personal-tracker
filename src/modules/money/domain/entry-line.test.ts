import { beforeAll, describe, expect, it } from "vitest"
import {
  accountRow,
  cardRow,
  categoryOf,
  categoryRow,
  checkRow,
  idOf,
  personRow,
  startCategories,
  startTypes,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { entry } from "../../../../tests/fixtures/money"
import { openMoney } from "../../../../tests/memory/money-app"
import { type Entry, lineOf, type MoneyLists } from "."

const [bank, card, loan, savings, cash, ravi] = [
  "Main bank",
  "Everyday card",
  "Bike loan",
  "Savings",
  "Cash",
  "Ravi",
].map(idOf) as [string, string, string, string, string, string]
const lunch = categoryRow("Lunch", { parentId: categoryOf("Food").id })

let lists: MoneyLists
beforeAll(async () => {
  const app = await openMoney({
    accountTypes: startTypes,
    accounts: [
      accountRow("Main bank"),
      cardRow("Everyday card"),
      accountRow("Bike loan", { typeId: typeOf("Loan").id }),
      accountRow("Savings", { typeId: typeOf("Savings").id }),
      accountRow("Cash", { typeId: typeOf("Cash").id }),
      personRow("Ravi"),
    ],
    balanceChecks: ["Main bank", "Everyday card", "Bike loan", "Savings", "Cash", "Ravi"].map(
      (name) => checkRow(name, 0),
    ),
    categories: [...startCategories, lunch],
  })
  lists = await app.lists()
})

const line = (change: Partial<Entry>) => lineOf(entry({ note: "", ...change }), lists)
const icon = (name: string) => typeOf(name).icon

describe("what a list says about an entry", () => {
  it("names an expense by its note, else by its category", () => {
    const food = { kind: "out", accountId: card, categoryId: categoryOf("Food").id } as const
    expect(line({ ...food, note: "Corner shop" })).toEqual({
      icon: categoryOf("Food").icon,
      title: "Corner shop",
      about: ["Food", "Everyday card"],
      tone: "out",
    })
    expect(line(food)).toMatchObject({ title: "Food", about: ["Everyday card"] })
    // Nothing is said twice, however it is written.
    expect(line({ ...food, note: "food" })).toMatchObject({ about: ["Everyday card"] })
  })

  it("says both names of a category inside another, with the picture of the main one", () => {
    const at = { kind: "out", accountId: card, categoryId: lunch.id } as const
    expect(line(at)).toMatchObject({
      icon: categoryOf("Food").icon,
      title: "Lunch",
      about: ["Food", "Everyday card"],
    })
  })

  it("calls money that came back a refund, and not income", () => {
    const back = { kind: "back", accountId: card, categoryId: categoryOf("Food").id } as const
    expect(line(back)).toMatchObject({
      title: "Refund",
      about: ["Food", "Everyday card"],
      tone: "in",
    })
    expect(line({ ...back, note: "Shirt" }).about).toEqual(["Refund", "Food", "Everyday card"])
  })

  it("shows whose money a transfer is about, and where it went", () => {
    const move = (accountId: string, toAccountId: string, note = "") =>
      line({ kind: "move", categoryId: null, accountId, toAccountId, note })
    expect(move(bank, cash)).toEqual({
      icon: icon("Cash"),
      title: "Cash withdrawn",
      about: ["Main bank to Cash"],
      tone: "moved",
    })
    expect(move(bank, card)).toMatchObject({ icon: icon("Credit card") })
    expect(move(bank, loan)).toMatchObject({ icon: icon("Loan") })
    expect(move(bank, savings)).toMatchObject({ icon: icon("Savings") })
    // What is paid says more than the savings that pay it.
    expect(move(savings, bank)).toMatchObject({ icon: icon("Savings"), title: "From Savings" })
    expect(move(savings, card)).toMatchObject({ icon: icon("Credit card") })
    expect(move(bank, ravi)).toMatchObject({ icon: "person", tone: "moved" })
    expect(move(ravi, bank)).toMatchObject({ icon: "person", tone: "in" })
    expect(move(bank, ravi, "Train")).toMatchObject({
      title: "Train",
      about: ["Lent to Ravi", "Main bank to Ravi"],
    })
  })
})
