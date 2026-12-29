import { describe, expect, it, vi } from "vitest"
import { makeGetLists } from "../../src/modules/money/application"
import { moneyContracts, type StoredAccount } from "../../src/modules/money/domain"
import { settingsRow } from "../fixtures/settings"
import {
  accountRow,
  cardRow,
  categoryOf,
  categoryRow,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  personRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { contextOf } from "../helpers/context"
import { moneyWorlds } from "./money-worlds"
import { forgetEverybody, Phone } from "./phone"
import { openD1 } from "./worlds"

/** The accounts, each with a check, as no account is ever made without one. */
const known = (...accounts: StoredAccount[]) => ({
  accounts,
  balanceChecks: accounts.map(({ name }) => checkRow(name, 0)),
})

describe.each(moneyWorlds)("the lists in %s", (_, open) => {
  const read = async (start: Parameters<typeof open>[0]) =>
    makeGetLists(await open(start))({}, contextOf())

  it("are empty before anything is there", async () => {
    expect(await read({})).toEqual({
      accounts: [],
      types: [],
      categories: [],
      people: [],
      words: [],
      payAccountId: null,
      incomeAccountId: null,
      monthlyBudget: null,
      goals: [],
      setAside: { total: 0, free: 0, over: 0 },
    })
  })

  it("stand in the order of their owner", async () => {
    const accounts = ["Main bank", "Cash", "Second bank"].map((name, index) =>
      accountRow(name, { position: 2 - index }),
    )
    const lists = await read({
      accountTypes: startTypes.toReversed(),
      categories: startCategories.toReversed(),
      ...known(...accounts),
    })
    expect(lists.accounts.map(({ name }) => name)).toEqual(["Second bank", "Cash", "Main bank"])
    expect(lists.types.map(({ name }) => name)).toEqual(startTypes.map(({ name }) => name))
    const expenses = lists.categories.filter(({ kind }) => kind === "out")
    expect(expenses.map(({ name }) => name).slice(0, 3)).toEqual(["House", "Food", "Groceries"])
  })

  it("give an account what the rules of money ask for", async () => {
    const loan = accountRow("Bike loan", { typeId: typeOf("Loan").id })
    const lists = await read({
      accountTypes: startTypes,
      ...known(
        accountRow("Main bank", { colour: "teal" }),
        cardRow("Everyday card", { limit: 1_00_000_00, position: 1 }),
        { ...loan, position: 2 },
        accountRow("Old cash", { typeId: typeOf("Cash").id, closedAt: 5, position: 3 }),
      ),
      items: [
        itemRow("Old payment", {
          entryKind: "move",
          label: "loan",
          toAccountId: loan.id,
          startsOn: "2026-06-03",
          endsOn: "2026-11-30",
          rule: { repeats: "month", every: 1, day: 3 },
        }),
        itemRow("New payment", {
          entryKind: "move",
          label: "loan",
          toAccountId: loan.id,
          startsOn: "2026-12-05",
          amount: 2_000_00,
          rateBps: 1200,
        }),
      ],
    })
    expect(lists.accounts).toMatchObject([
      {
        name: "Main bank",
        holder: "me",
        behaviour: "spend",
        cash: false,
        counts: true,
        colour: "teal",
        closed: false,
        card: null,
        loan: null,
        payment: null,
      },
      {
        behaviour: "card",
        card: { statementDay: 20, dueDay: 8, paidFromId: idOf("Main bank") },
        limit: 1_00_000_00,
      },
      {
        behaviour: "loan",
        loan: { rateBps: 1200, paymentDay: 5 },
        payment: { amount: 2_000_00, paidFromId: idOf("Main bank") },
      },
      { name: "Old cash", cash: true, closed: true },
    ])
  })

  it("count from the last check: the latest day, and of one day the one entered last", async () => {
    const lists = await read({
      accountTypes: startTypes,
      accounts: [accountRow("Main bank"), personRow("Ravi")],
      balanceChecks: [
        checkRow("Main bank", 1_00, { id: idOf("a"), date: "2026-12-01", checkedAt: 9 }),
        checkRow("Main bank", 3_00, { id: idOf("c"), checkedAt: 2 }),
        checkRow("Main bank", 2_00, { id: idOf("b"), checkedAt: 1 }),
        checkRow("Ravi", -5_00),
      ],
    })
    expect(lists.accounts).toMatchObject([{ balance: 3_00 }])
    expect(lists.people).toMatchObject([{ name: "Ravi", holder: "person", balance: -5_00 }])
  })

  it("add what came after the last check, for both sides of a transfer", async () => {
    const [main, second, ravi] = ["Main bank", "Second bank", "Ravi"].map(idOf)
    if (main === undefined || second === undefined || ravi === undefined) throw new Error("no id")
    const lists = await read({
      accountTypes: startTypes,
      accounts: [
        accountRow("Main bank"),
        accountRow("Second bank", { position: 1 }),
        personRow("Ravi"),
      ],
      balanceChecks: [
        checkRow("Main bank", 1_000_00, { checkedAt: 5 }),
        checkRow("Second bank", 50_00, { date: "2026-12-22" }),
        checkRow("Ravi", 0),
      ],
      transactions: [
        entryRow("Before", { date: "2026-12-19" }),
        entryRow("Same day, earlier", { date: "2026-12-20", enteredAt: 4 }),
        entryRow("Same day, later", { date: "2026-12-20", enteredAt: 6, amount: 1_00 }),
        entryRow("Seen already", { date: "2026-12-20", enteredAt: 7, beforeCheck: true }),
        entryRow("Lunch", { amount: 120_00 }),
        entryRow("Taken back", { kind: "back", amount: 20_00 }),
        entryRow("Interest", { kind: "in", amount: 3_00, date: "2026-12-25" }),
        // Known already in the second bank, and new for the first.
        entryRow("Moved", { kind: "move", toAccountId: second, amount: 300_00 }),
        entryRow("Lent", { kind: "move", toAccountId: ravi, amount: 40_00 }),
        entryRow("Tomorrow", { date: "2026-12-26" }),
      ],
    })
    expect(lists.accounts).toMatchObject([
      { id: main, balance: 1_000_00 - 1_00 - 120_00 + 20_00 + 3_00 - 300_00 - 40_00 },
      { id: second, balance: 50_00 },
    ])
    expect(lists.people).toMatchObject([{ id: ravi, balance: 40_00 }])
  })

  it("add to a check of a statement what was moved to the next bill, of its last days only", async () => {
    const onCard = { accountId: idOf("Everyday card"), nextBill: true, amount: 1_00 }
    const lists = await read({
      accountTypes: startTypes,
      accounts: [accountRow("Main bank"), cardRow("Everyday card", { position: 1 })],
      balanceChecks: [
        checkRow("Main bank", 0),
        checkRow("Everyday card", -500_00, { ofStatement: true, checkedAt: 9 }),
      ],
      transactions: [
        entryRow("Too long before", { ...onCard, date: "2026-12-14" }),
        entryRow("First day", { ...onCard, date: "2026-12-15" }),
        entryRow("Last day", { ...onCard, date: "2026-12-20" }),
        entryRow("At the same moment", {
          ...onCard,
          nextBill: false,
          date: "2026-12-20",
          enteredAt: 9,
        }),
        entryRow("On the bill", { ...onCard, nextBill: false, date: "2026-12-18" }),
      ],
    })
    expect(lists.accounts).toMatchObject([{ balance: 0 }, { balance: -502_00 }])
  })

  it("add the interest of a loan since its check", async () => {
    const loan = accountRow("Bike loan", { typeId: typeOf("Loan").id })
    const lists = await makeGetLists(
      await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), loan],
        balanceChecks: [
          checkRow("Main bank", 5_00),
          checkRow("Bike loan", -1_00_000_00, { date: "2026-12-05" }),
        ],
        items: [
          itemRow("Bike loan", {
            entryKind: "move",
            label: "loan",
            toAccountId: loan.id,
            rateBps: 1200,
          }),
        ],
      }),
    )({}, contextOf({ today: "2027-01-05" }))
    // One percent of a lakh for one month.
    expect(lists.accounts.map(({ balance }) => balance)).toEqual([5_00, -1_01_000_00])
  })

  it("hold the smaller categories, the hidden ones and the usual accounts", async () => {
    const food = categoryOf("Food")
    const lists = await read({
      accountTypes: startTypes,
      categories: [
        food,
        categoryRow("Lunch", { parentId: food.id }),
        categoryRow("Pets", { hidden: true, position: 20 }),
      ],
      ...known(accountRow("Main bank")),
      settings: [
        settingsRow({ payAccountId: idOf("Main bank"), incomeAccountId: idOf("Main bank") }),
      ],
    })
    expect(lists.categories).toMatchObject([
      { name: "Lunch", parentId: food.id, icon: null, starter: null },
      { name: "Food", parentId: null, icon: "food", starter: "food", hidden: false },
      { name: "Pets", hidden: true },
    ])
    expect(lists).toMatchObject({
      payAccountId: idOf("Main bank"),
      incomeAccountId: idOf("Main bank"),
    })
  })
})

it("say so when an account has no figure, and never show zero for it", async () => {
  const [, open] = moneyWorlds[0]
  const store = await open({ accountTypes: startTypes, accounts: [accountRow("Main bank")] })
  await expect(makeGetLists(store)({}, contextOf())).rejects.toThrow("Impossible")
})

describe("a new owner", () => {
  const listsOf = async (phone: Phone) => (await phone.send(moneyContracts.lists, {})).body

  it("has seven types and seventeen categories, and gets them once", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined)
    await openD1({})
    const phone = await Phone.new()
    await phone.setUp()
    const lists = await listsOf(phone)
    expect(lists.types).toHaveLength(7)
    expect(lists.categories).toHaveLength(17)

    // Every way in was lost, and set-up opened again. The records stayed.
    await forgetEverybody()
    const newPhone = await Phone.new()
    await newPhone.setUp()
    expect(await listsOf(newPhone)).toEqual(lists)

    // Neither do types come back that were removed, one after the other.
    await openD1({ categories: startCategories })
    await forgetEverybody()
    const lastPhone = await Phone.new()
    await lastPhone.setUp()
    expect(await listsOf(lastPhone)).toMatchObject({ types: [], categories: { length: 17 } })
  })
})
