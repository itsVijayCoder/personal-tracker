import { beforeEach, describe, expect, it } from "vitest"
import type { Rows } from "../../src/platform/database/tables"
import { BrokenConstraint, type Change } from "../../src/shared/commit"
import {
  accountRow,
  cardRow,
  categoryRow,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  personRow,
  settlementRow,
  startTypes,
  useRow,
} from "../fixtures/lists"
import { contextOf } from "../helpers/context"
import type { World } from "../memory/world"
import { openD1 } from "./worlds"

/* What the database itself refuses, whatever a use case has overlooked. */

const bank = accountRow("Main bank")
const food = categoryRow("Food at home")
let world: World

beforeEach(async () => {
  world = await openD1({ accountTypes: startTypes, accounts: [bank], categories: [food] })
})

const insertAt =
  (revision: number) =>
  <T extends keyof Rows>(table: T, ...rows: Rows[T][]) =>
    world.commit.commit(
      rows.map((row) => ({ op: "insert", table, row }) as Change<Rows>),
      { label: "", undo: false },
      contextOf({ revision }),
    )
const insert = insertAt(0)
/** After something else was stored. */
const next = insertAt(1)
const stored = (running: Promise<unknown>) => expect(running).resolves.toBeDefined()
const refused = (running: Promise<unknown>) => expect(running).rejects.toThrow(BrokenConstraint)

/** The same name once more, on a row of its own. */
const again = <Row extends { id: string }>(row: Row, change: Partial<Row> = {}): Row => ({
  ...row,
  id: idOf("again"),
  ...change,
})

describe("a name", () => {
  it("belongs to one open account", () => refused(insert("accounts", again(bank))))
  it("can be that of a closed account as well", () =>
    stored(insert("accounts", again(bank, { closedAt: 1 }))))
  it("can be that of a person as well", async () => {
    await stored(insert("accounts", personRow("Ravi"), again(accountRow("Ravi"))))
  })

  it("belongs to one main category of a kind", async () => {
    await refused(insert("categories", again(food)))
    await stored(insert("categories", again(food, { kind: "in" })))
  })
  it("can be that of a hidden category as well", () =>
    stored(insert("categories", again(food, { hidden: true }))))
  it("belongs to one smaller category of the same main one, which can share it", async () => {
    const inside = categoryRow("Food at home", { id: idOf("inside"), parentId: food.id })
    await refused(insert("categories", inside, again(inside)))
    const other = categoryRow("Other food")
    await stored(insert("categories", other, inside, again(inside, { parentId: other.id })))
  })

  it("belongs to one type", () =>
    refused(insert("accountTypes", ...startTypes.slice(0, 1).map((type) => again(type)))))
})

describe("an account", () => {
  it("of your own has a type, and a person has none", async () => {
    await refused(insert("accounts", accountRow("Cash", { typeId: null })))
    await refused(insert("accounts", { ...personRow("Meena"), typeId: bank.typeId }))
  })

  it("works as its type does, which cannot change while it is there", async () => {
    await refused(insert("accounts", again(bank, { name: "Card", behaviour: "card" })))
    const [type] = startTypes.filter(({ id }) => id === bank.typeId)
    if (type === undefined) throw new Error("no type")
    const change = (part: Partial<typeof type>) =>
      world.commit.commit(
        [{ op: "update", table: "accountTypes", before: type, after: { ...type, ...part } }],
        { label: "", undo: false },
        contextOf(),
      )
    await refused(change({ behaviour: "aside" }))
    await stored(change({ name: "Bank", nameKey: "bank" }))
  })

  it("that is a card has both days and somebody who pays", async () => {
    await refused(insert("accounts", cardRow("Card", { paidFromId: null })))
    await refused(insert("accounts", cardRow("Card", { dueDay: null })))
    await refused(insert("accounts", cardRow("Card", { statementDay: null })))
    await refused(insert("accounts", cardRow("Card", { paidFromId: idOf("Card") })))
    await stored(insert("accounts", cardRow("Card")))
  })

  it.each([0, 29])("has no day %i", async (day) => {
    await refused(insert("accounts", cardRow("Card", { statementDay: day })))
    await refused(insert("accounts", cardRow("Card", { dueDay: day })))
  })
  it("can have the days 1 and 28", () =>
    stored(insert("accounts", cardRow("Card", { statementDay: 1, dueDay: 28 }))))
})

describe("an item", () => {
  it.each([
    ["without an amount", { amount: 0 }],
    ["that moves money nowhere", { entryKind: "move", label: "move" }],
    ["that is an expense and reaches an account", { toAccountId: idOf("Second") }],
    ["from an account to itself", { entryKind: "move", toAccountId: bank.id }],
    ["of an account that does not exist", { accountId: idOf("Nowhere") }],
  ] as const)("%s is refused", async (_, change) => {
    await refused(insert("items", itemRow("Rent", change)))
  })
})

describe("an entry", () => {
  const second = accountRow("Second bank", { position: 1 })
  const move = { kind: "move", toAccountId: second.id } as const
  beforeEach(async () => {
    await insert("accounts", second)
  })

  it.each([
    ["without an amount", { amount: 0 }],
    ["of a kind that does not exist", { kind: "gift" as "in" }],
    ["that moves money nowhere", { kind: "move" }],
    ["that is an expense and reaches an account", { toAccountId: second.id }],
    ["that is income and reaches an account", { kind: "in", toAccountId: second.id }],
    ["that is a refund and reaches an account", { kind: "back", toAccountId: second.id }],
    ["from an account to itself", { kind: "move", toAccountId: bank.id }],
    ["of an account that does not exist", { accountId: idOf("Nowhere") }],
    ["to an account that does not exist", { ...move, toAccountId: idOf("Nowhere") }],
    ["in a category that does not exist", { categoryId: idOf("Nowhere") }],
    ["of an item that does not exist", { itemId: idOf("Nowhere") }],
  ] as const)("%s is refused", (_, change) =>
    refused(next("transactions", entryRow("Lunch", change))),
  )

  it.each([
    ["an expense", { categoryId: food.id }],
    ["income", { kind: "in" }],
    ["a refund", { kind: "back", categoryId: food.id }],
    ["a transfer", move],
  ] as const)("can be %s", (_, change) => stored(next("transactions", entryRow("Any", change))))

  it("that was made on a device without a connection is stored once", () => {
    const row = entryRow("Tea", { clientId: "made-offline" })
    return refused(next("transactions", row, { ...row, id: idOf("Tea again") }))
  })
})

describe("what became of a date of an item", () => {
  const [rent, paid] = [itemRow("Rent"), entryRow("December rent", { itemId: idOf("Rent") })]
  const settled = settlementRow("Rent", "2026-12-05", { transactionId: paid.id })
  beforeEach(async () => {
    await insert("items", rent)
    await next("transactions", paid)
  })
  const then = insertAt(2)

  it("is stored once for each date", async () => {
    await stored(then("settlements", settled))
    const twice = settlementRow("Rent", "2026-12-05", { id: idOf("twice"), result: "skipped" })
    await refused(insertAt(3)("settlements", twice))
  })
  it("names the entry when it was paid, and only then", async () => {
    await refused(then("settlements", { ...settled, transactionId: null }))
    await refused(then("settlements", { ...settled, result: "skipped" }))
    await refused(then("settlements", { ...settled, result: "reopened" }))
  })
  it("has an entry of its own", () => {
    const other = settlementRow("Rent", "2026-11-05", { transactionId: paid.id })
    return refused(then("settlements", settled, other))
  })
  it("does not let go of its entry", async () => {
    await then("settlements", settled)
    const change = { op: "delete", table: "transactions", before: { ...paid, version: 2 } } as const
    await refused(
      world.commit.commit([change], { label: "", undo: false }, contextOf({ revision: 3 })),
    )
  })
  it("belongs to an item that is there", () =>
    refused(then("settlements", { ...settled, itemId: idOf("Nowhere") })))
})

it("counts the use of a subscription once a week, and never below zero", async () => {
  await insert("items", itemRow("Music"))
  const week = useRow("Music", "2026-12-21", 3)
  await refused(next("usage", { ...week, count: -1 }))
  await refused(next("usage", week, { ...week, id: idOf("again") }))
  await stored(next("usage", { ...week, count: 0 }))
})

it("keeps one bill of a card for each statement day", async () => {
  const bill = {
    id: idOf("one"),
    version: 0,
    updatedAt: 0,
    accountId: bank.id,
    statementDate: "2026-12-20",
    dueDate: "2027-01-08",
    ...{ endsOn: null, paidFromId: null },
    amount: 3_000_00,
    confirmed: true,
    reopened: false,
    transactionId: null,
  } as const
  await refused(insert("cardStatements", bill, { ...bill, id: idOf("two") }))
})

it("does not let go of an account that something points to", async () => {
  await insert("balanceChecks", checkRow("Main bank", 0))
  const change = { op: "delete", table: "accounts", before: { ...bank } } as const
  await refused(
    world.commit.commit([change], { label: "", undo: false }, contextOf({ revision: 1 })),
  )
})
