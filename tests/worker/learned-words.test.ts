import { beforeEach, describe, expect, it } from "vitest"
import type { EntryInput, StoredWords } from "../../src/modules/money/domain"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  categoryOf,
  categoryRow,
  checkRow,
  entryRow,
  idOf,
  personRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import type { MoneyApp } from "../memory/money-app"
import { moneyWorlds } from "./money-worlds"

const [food, travel, shopping] = ["Food", "Travel", "Shopping"].map(
  (name) => categoryOf(name).id,
) as [string, string, string]
const lunch = categoryRow("Lunch", { parentId: food })

const words = (text: string, categoryId: string, change: Partial<StoredWords> = {}) => ({
  id: idOf(`word ${text}`),
  version: 1,
  updatedAt: 0,
  kind: "out" as const,
  words: text,
  categoryId,
  ...change,
})
const spent = (note: string, categoryId: string, change: Partial<EntryInput> = {}): EntryInput => ({
  id: newId(),
  version: 0,
  kind: "out",
  accountId: idOf("Main bank"),
  toAccountId: null,
  amount: 120_00,
  date: "2026-12-25",
  note,
  categoryId,
  beforeCheck: false,
  toBeforeCheck: false,
  ...change,
})

describe.each(moneyWorlds)("words that corrections teach, in %s", (_, open) => {
  let app: MoneyApp
  const start = (learned: StoredWords[] = []) =>
    open({
      accountTypes: startTypes,
      accounts: [accountRow("Main bank"), personRow("Ravi")],
      balanceChecks: [checkRow("Main bank", 0), checkRow("Ravi", 0)],
      categories: [...startCategories, lunch],
      categoryWords: learned,
    })
  beforeEach(async () => {
    app = await start()
  })
  const known = async () =>
    Object.fromEntries((await app.lists()).words.map((one) => [one.words, one.categoryId]))

  it("come from a note that was changed to another category", async () => {
    const entry = spent("Tiffin", lunch.id)
    await app.saveEntry(entry)
    expect(await known()).toEqual({ tiffin: lunch.id })
    await app.saveEntry({ ...entry, version: 1, categoryId: food })
    expect(await known()).toEqual({ tiffin: food })
  })

  it("are not learned where the app picks the same", async () => {
    await app.saveEntry(spent("Lunch", food))
    await app.saveEntry(spent("570", shopping))
    await app.saveEntry(spent("", shopping))
    expect(await known()).toEqual({})
  })

  it("are not learned again when only the amount changes", async () => {
    const entry = spent("Tiffin", food)
    const first = await app.saveEntry(entry)
    await app.saveEntry(spent("tiffin", travel))
    await app.saveEntry({ ...entry, version: 1, amount: 1_00 })
    expect(await known()).toEqual({ tiffin: travel })
    expect(first.changeId).not.toBeNull()
  })

  it("come from what somebody pays back, and never from a plain transfer", async () => {
    const move = { kind: "move", toAccountId: idOf("Ravi") } as const
    await app.saveEntry(spent("Tiffin", food, move))
    await app.saveEntry(spent("Help", food, { ...move, categoryId: null }))
    expect(await known()).toEqual({ tiffin: food })
  })

  it("go with Undo of the entry that taught them", async () => {
    await app.saveEntry(spent("Tiffin", food))
    const saved = await app.saveEntry(spent("Tiffin", travel))
    await app.undo(saved)
    expect(await known()).toEqual({ tiffin: food })
  })

  it("stand for the main category once the smaller one goes", async () => {
    await app.saveEntry(spent("Tiffin", lunch.id))
    const { id, version, name } = categoryOf("Food")
    const saved = await app.saveCategory({
      ...{ id, version, name, kind: "out", icon: "food", budget: null, smaller: [] },
    })
    expect(await known()).toEqual({ tiffin: food })
    await app.undo(saved)
    expect(await known()).toEqual({ tiffin: lunch.id })
  })

  it("go with a category that is deleted", async () => {
    app = await start([words("cinema night", categoryOf("Fun").id)])
    const { id, version } = categoryOf("Fun")
    expect(await app.removeCategory({ id, version })).toMatchObject({ deleted: true })
    expect(await known()).toEqual({})
  })

  it("make room for new ones when there are five hundred", async () => {
    const many = Array.from({ length: 500 }, (_one, index) =>
      words(`old ${String.fromCodePoint(0x4e00 + index)}`, food, { updatedAt: index }),
    )
    app = await start(many)
    await app.saveEntry(spent("Tiffin", food))
    const now = await known()
    expect(Object.keys(now)).toHaveLength(500)
    expect(now).toHaveProperty("tiffin")
    expect(now).not.toHaveProperty(many[0]?.words ?? "")
  })
})

describe.each(moneyWorlds)("what is bought often, in %s", (_, open) => {
  it("is what was bought most in the last weeks, as it was the last time", async () => {
    const tea = { note: "Tea", categoryId: food }
    const app = await open({
      accountTypes: startTypes,
      accounts: [accountRow("Main bank"), accountRow("Cash", { position: 1 }), personRow("Ravi")],
      balanceChecks: ["Main bank", "Cash", "Ravi"].map((name) => checkRow(name, 0)),
      categories: [...startCategories, categoryRow("Pets", { hidden: true, position: 30 })],
      transactions: [
        entryRow("bus", { note: "Bus", categoryId: travel, enteredAt: 9 }),
        entryRow("tea 1", { ...tea, amount: 20_00 }),
        entryRow("tea 2", {
          ...tea,
          note: "tea",
          amount: 30_00,
          enteredAt: 8,
          accountId: idOf("Cash"),
        }),
        entryRow("tea 3", { ...tea, note: "Tea", date: "2026-12-19", amount: 10_00 }),
        // None of these is offered.
        entryRow("old", { note: "Old", categoryId: food, date: "2026-11-20" }),
        entryRow("cat", { note: "Cat food", categoryId: idOf("Pets") }),
        entryRow("refund", { note: "Shirt", kind: "back", categoryId: shopping }),
        entryRow("gone", { note: "Gone", categoryId: food, accountId: idOf("Ravi") }),
      ],
    })
    expect(await app.oftenBought()).toEqual({
      bought: [
        {
          id: idOf("tea 2"),
          accountId: idOf("Cash"),
          categoryId: food,
          note: "tea",
          amount: 30_00,
        },
        {
          id: idOf("bus"),
          accountId: idOf("Main bank"),
          categoryId: travel,
          note: "Bus",
          amount: 200_00,
        },
      ],
    })
  })
})
