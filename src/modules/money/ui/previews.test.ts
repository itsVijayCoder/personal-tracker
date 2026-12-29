import { beforeEach, expect, it } from "vitest"
import {
  accountRow,
  categoryOf,
  categoryRow,
  itemRow,
  startCategories,
  cardRow,
  checkRow,
  idOf,
  startTypes,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { type MoneyApp, openMoney } from "../../../../tests/memory/money-app"
import type { AccountInput, CategoryInput, MoneyLists, ReorderInput } from "../domain"
import {
  inNewOrder,
  withAccount,
  withAccountAgain,
  withCategory,
  withCategoryAgain,
  withoutAccount,
  withoutCategory,
  withoutType,
  withPerson,
  withType,
} from "./previews"

/* What a screen shows at once is what the server then answers. */

let app: MoneyApp
let before: MoneyLists

beforeEach(async () => {
  app = await openMoney({
    accountTypes: startTypes,
    accounts: [
      accountRow("Main bank"),
      accountRow("Second bank", { position: 1 }),
      cardRow("Everyday card", { position: 2 }),
      accountRow("Old wallet", { position: 3, closedAt: 1 }),
    ],
    balanceChecks: ["Main bank", "Second bank", "Everyday card", "Old wallet"].map((name) =>
      checkRow(name, 0),
    ),
    categories: [
      ...startCategories,
      categoryRow("Lunch", { parentId: categoryOf("Food").id }),
      categoryRow("Coffee", { parentId: categoryOf("Food").id, position: 1 }),
    ],
    items: [itemRow("Canteen", { categoryId: idOf("Lunch"), status: "ended" })],
    settings: [
      settingsRow({ payAccountId: idOf("Second bank"), incomeAccountId: idOf("Second bank") }),
    ],
  })
  before = await app.lists()
})

/** Without what only the server works out: what stops others, and since when a loan costs what. */
const shown = ({ accounts, ...lists }: MoneyLists) => ({
  ...lists,
  accounts: accounts.map(({ loan, ...account }) => ({
    ...account,
    loan: loan && { ...loan, since: null },
    stops: [],
    used: false,
  })),
})
const check = async (preview: MoneyLists) => {
  expect(shown(preview)).toEqual(shown(await app.lists()))
}
const seen = (name: string) => {
  const found = [...before.accounts, ...before.types].find((one) => one.name === name)
  return { id: found?.id ?? "", version: found?.version ?? 0 }
}

const newOne = { id: idOf("New one"), version: 0, colour: "teal", opening: 500_00 } as const
const bank = { paidFromId: idOf("Main bank") }
it.each<[string, AccountInput["details"]]>([
  ["Bank account", { counts: false }],
  ["Savings", {}],
  ["Credit card", { ...bank, statementDay: 20, dueDay: 8, billed: 100_00, limit: 900_00 }],
  ["Loan", { ...bank, payment: 100_00, paymentDay: 5, rateBps: null }],
])("a new account: %s", async (type, details) => {
  const { id: typeId, behaviour } = typeOf(type)
  const input: AccountInput = { ...newOne, name: "New one", typeId, behaviour, details }
  await app.saveAccount(input)
  await check(withAccount(before, input))
})

it("an account that changes", async () => {
  const input: AccountInput = {
    ...seen("Second bank"),
    name: "Deposits",
    typeId: typeOf("Savings").id,
    behaviour: "aside",
    colour: "clay",
    opening: null,
    details: {},
  }
  await app.saveAccount(input)
  await check(withAccount(before, input))
})

it("an account that is closed or deleted, and what it was chosen for", async () => {
  const input = { ...seen("Second bank"), insteadId: idOf("Main bank") }
  await app.closeAccount(input)
  await check(withoutAccount(before, input))

  await app.reopenAccount(seen("Old wallet"))
  await check(withAccountAgain(withoutAccount(before, input), seen("Old wallet")))
})

it("types", async () => {
  const { id, version } = newOne
  const type = { id, version, name: "Meal card", icon: "food", behaviour: "spend" } as const
  await app.saveType(type)
  await check(withType(before, type))
  await app.removeType(seen("Loan"))
  await check(withoutType(withType(before, type), seen("Loan")))
})

it("an order", async () => {
  const [first, second, third, last] = before.accounts.map(({ id }) => id)
  const ids = [third, first, second, last].map(String)
  const accounts: ReorderInput = { list: "accounts", ids }
  await app.reorder(accounts)
  await check(inNewOrder(before, accounts))

  const kind: ReorderInput = { list: "in", ids: [categoryOf("Gift").id] }
  await app.reorder(kind)
  expect(inside(inNewOrder(before, kind))).toEqual(inside(await app.lists()))
})

/** A list of each kind, and of each main one, as a page reads them. */
const inside = ({ categories }: MoneyLists) =>
  Map.groupBy(categories, ({ kind, parentId }) => parentId ?? kind)

it("categories", async () => {
  const seenOne = (name: string) => {
    const { id, version } = categoryOf(name)
    return { id, version }
  }
  const garden: CategoryInput = {
    id: idOf("Garden"),
    version: 0,
    kind: "out",
    name: "Garden",
    icon: "flag",
    budget: 900_00,
    smaller: [{ id: idOf("Plants"), name: "Plants" }],
  }
  await app.saveCategory(garden)
  let now = withCategory(before, garden)
  expect(inside(now)).toEqual(inside(await app.lists()))

  const food: CategoryInput = {
    ...seenOne("Food"),
    kind: "out",
    name: "Eating",
    icon: "coffee",
    budget: null,
    smaller: [
      { id: idOf("Coffee"), name: "Coffee and tea" },
      { id: idOf("Snacks"), name: "Snacks" },
    ],
  }
  await app.saveCategory(food)
  now = withCategory(now, food)
  expect(inside(now)).toEqual(inside(await app.lists()))

  const eating = { id: food.id, version: food.version + 1 }
  await app.removeCategory(eating)
  await app.removeCategory(seenOne("Fun"))
  now = withoutCategory(withoutCategory(now, eating), seenOne("Fun"))
  expect(inside(now)).toEqual(inside(await app.lists()))

  await app.showCategory({ ...eating, version: eating.version + 1 })
  expect(inside(withCategoryAgain(now, eating))).toEqual(inside(await app.lists()))
})

it("somebody new", async () => {
  const input = { id: idOf("Meena"), name: "Meena" }
  await app.savePerson(input)
  await check(withPerson(before, input))
})
