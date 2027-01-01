import { beforeEach, describe, expect, it } from "vitest"
import { makeSaveEntry } from "../../src/modules/money/application"
import type { EntryInput } from "../../src/modules/money/domain"
import { newId } from "../../src/shared/id"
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
import type { MoneyApp } from "../memory/money-app"
import { moneyWorlds, refusal } from "./money-worlds"

const food = categoryOf("Food").id
const lunch = categoryRow("Lunch", { parentId: food })
const [bank, second, card, loan, ravi, old] = [
  "Main bank",
  "Second bank",
  "Everyday card",
  "Bike loan",
  "Ravi",
  "Old bank",
].map(idOf) as [string, string, string, string, string, string]

/** Lunch for ₹570 by card today, as the form sends it, unless told otherwise. */
const newEntry = (change: Partial<EntryInput> = {}): EntryInput => ({
  id: newId(),
  version: 0,
  kind: "out",
  accountId: card,
  toAccountId: null,
  amount: 570_00,
  date: "2026-12-25",
  note: "",
  categoryId: food,
  beforeCheck: false,
  toBeforeCheck: false,
  ...change,
})

describe.each(moneyWorlds)("entries in %s", (_, open) => {
  let app: MoneyApp

  beforeEach(async () => {
    app = await open({
      accountTypes: startTypes,
      accounts: [
        accountRow("Main bank"),
        accountRow("Second bank", { position: 1 }),
        cardRow("Everyday card", { position: 2 }),
        accountRow("Bike loan", { position: 3, typeId: typeOf("Loan").id }),
        personRow("Ravi"),
        accountRow("Old bank", { position: 5, closedAt: 9 }),
      ],
      balanceChecks: [
        checkRow("Main bank", 5_000_00),
        checkRow("Second bank", 0),
        checkRow("Everyday card", -1_000_00),
        checkRow("Bike loan", -60_000_00),
        checkRow("Ravi", 0),
        checkRow("Old bank", 0, { date: "2026-12-01" }),
      ],
      categories: [...startCategories, lunch, categoryRow("Pets", { hidden: true, position: 30 })],
      items: [
        itemRow("Bike loan", {
          entryKind: "move",
          label: "loan",
          toAccountId: loan,
          rateBps: 1200,
        }),
      ],
      transactions: [
        entryRow("Old pet food", { categoryId: idOf("Pets"), amount: 100_00 }),
        entryRow("Old lunch", { accountId: old, categoryId: food, amount: 50_00 }),
        entryRow("Old salary", {
          kind: "in",
          accountId: old,
          categoryId: categoryOf("Salary").id,
          amount: 50_00,
        }),
      ],
    })
  })

  const rowOf = async (id: string) => (await app.rows("transactions")).find((row) => row.id === id)
  /** The form as it opens for an entry that is there. */
  const edit = async (name: string, change: Partial<EntryInput> = {}): Promise<EntryInput> => {
    const row = await rowOf(idOf(name))
    if (row === undefined) throw new Error(`no entry ${name}`)
    const { id, version, kind, accountId, toAccountId, amount, date, note, categoryId } = row
    const { beforeCheck, toBeforeCheck } = row
    return {
      ...{ id, version, kind, accountId, toAccountId, amount, date, note, categoryId },
      ...{ beforeCheck, toBeforeCheck },
      ...change,
    }
  }
  const balanceIn = async (id: string) => {
    const { accounts, people } = await app.lists()
    return [...accounts, ...people].find((one) => one.id === id)?.balance
  }

  describe("a new one", () => {
    it("is stored as it was sent, at the moment it came", async () => {
      const entry = newEntry({ note: "Lunch with Meena" })
      await app.saveEntry(entry)
      expect(await rowOf(entry.id)).toEqual({
        ...entry,
        version: 1,
        updatedAt: contextOf().now,
        enteredAt: contextOf().now,
        note: "Lunch with Meena",
        goalId: null,
        itemId: null,
        assumed: false,
        beforeCheck: false,
        toBeforeCheck: false,
        nextBill: false,
        notForBill: false,
        clientId: null,
        personSince: null,
      })
    })

    it("is stored once when the request comes twice", async () => {
      const entry = newEntry()
      const first = await app.saveEntry(entry)
      expect(first).toMatchObject({ balances: [{ accountId: card, balance: -1_570_00 }] })
      expect(await app.saveEntry(entry)).toEqual({ ...first, changeId: null })
      expect(await balanceIn(card)).toBe(-1_570_00)
    })

    it("is refused when it comes again with something else in it", async () => {
      const entry = newEntry()
      await app.saveEntry(entry)
      expect(await refusal(app.saveEntry({ ...entry, amount: 600_00 }))).toBe(
        "This was saved already, and was changed since. You will find it under All entries.",
      )
      expect(await balanceIn(card)).toBe(-1_570_00)
    })

    it("is not stored when its account is closed between reading and storing", async () => {
      const save = makeSaveEntry({
        money: app.money,
        commit: {
          commit: async (...given) => {
            const { version } = await app.account("Second bank")
            await app.closeAccount({ id: second, version, insteadId: null })
            return app.commit.commit(...given)
          },
        },
      })
      const entry = newEntry({ accountId: second })
      const context = contextOf({ revision: await app.revision() })
      // The browser sends it again after this answer, and then hears about the account.
      await expect(save(entry, context)).rejects.toMatchObject({ code: "busy" })
      expect(await rowOf(entry.id)).toBeUndefined()
      expect(await refusal(app.saveEntry(entry))).toMatch(/Choose another one\.$/)
    })

    it("can be read by its id, to see what became of it", async () => {
      const entry = newEntry()
      expect(await app.entry({ id: entry.id })).toEqual({ entry: null, due: null })
      await app.saveEntry(entry)
      expect(await app.entry({ id: entry.id })).toMatchObject({ entry: { ...entry, version: 1 } })
    })

    it.each<[string, Partial<EntryInput>, Record<string, number>]>([
      ["an expense", {}, { [card]: -1_570_00 }],
      [
        "income",
        { kind: "in", accountId: bank, categoryId: categoryOf("Salary").id },
        { [bank]: 5_470_00 },
      ],
      ["a refund", { kind: "back" }, { [card]: -430_00 }],
      [
        "a card payment",
        { kind: "move", accountId: bank, toAccountId: card, categoryId: null },
        { [bank]: 4_330_00, [card]: -430_00 },
      ],
      [
        "more for a loan",
        {
          ...{ kind: "move", accountId: bank, toAccountId: loan, categoryId: null },
          notFor: [idOf("Bike loan")],
        },
        { [bank]: 4_330_00, [loan]: -59_430_00 },
      ],
      [
        "something a friend will pay back",
        { kind: "move", accountId: card, toAccountId: ravi, categoryId: food },
        { [card]: -1_570_00, [ravi]: 570_00 },
      ],
      ["what a friend will not pay back", { accountId: ravi }, { [ravi]: -570_00 }],
    ])("can be %s, and says what its accounts hold now", async (_kind, change, balances) => {
      const saved = await app.saveEntry(newEntry(change))
      const said = Object.fromEntries(
        saved.balances.map(({ accountId, balance }) => [accountId, balance]),
      )
      expect(said).toEqual(balances)
      for (const [id, balance] of Object.entries(balances))
        expect(await balanceIn(id)).toBe(balance)
    })

    it("from before the last check changes no balance, and says so", async () => {
      const saved = await app.saveEntry(newEntry({ date: "2026-12-19" }))
      expect(saved).toMatchObject({ balances: [{ accountId: card, balance: -1_000_00 }] })
    })

    it("can be undone", async () => {
      const entry = newEntry()
      await app.undo(await app.saveEntry(entry))
      expect(await rowOf(entry.id)).toBeUndefined()
      expect(await balanceIn(card)).toBe(-1_000_00)
    })

    it.each<[string, Partial<EntryInput>, string, string]>([
      ["of tomorrow", { date: "2026-12-26" }, "date", "This day is still to come."],
      ["without a category", { categoryId: null }, "categoryId", "Pick a category."],
      [
        "in a category that is gone",
        { categoryId: idOf("Nowhere") },
        "categoryId",
        "This category is not there any more. Pick another one.",
      ],
      [
        "in a hidden category",
        { categoryId: idOf("Pets") },
        "categoryId",
        "Pets is hidden now. Pick another one.",
      ],
      [
        "of an expense among income",
        { categoryId: categoryOf("Salary").id },
        "categoryId",
        "Salary is for income. Pick another one.",
      ],
      [
        "of income among expenses",
        { kind: "in" },
        "categoryId",
        "Food is for expenses. Pick another one.",
      ],
      [
        "from an account that is gone",
        { accountId: idOf("Nowhere") },
        "accountId",
        "This account is not there any more. Choose another one.",
      ],
      [
        "from a closed account",
        { accountId: old },
        "accountId",
        "Old bank is closed now. Choose another one.",
      ],
      [
        "that goes nowhere",
        { kind: "move", categoryId: null },
        "toAccountId",
        "Choose where it goes.",
      ],
      [
        "to where it came from",
        { kind: "move", toAccountId: card, categoryId: null },
        "toAccountId",
        "Choose two different accounts.",
      ],
      [
        "to a closed account",
        { kind: "move", toAccountId: old, categoryId: null },
        "toAccountId",
        "Old bank is closed now. Choose another one.",
      ],
    ])("%s is refused, and says at which field", async (_what, change, field, message) => {
      await expect(app.saveEntry(newEntry(change))).rejects.toMatchObject({
        code: "rule",
        detail: { [field]: message },
      })
      expect(await app.revision()).toBe(0)
    })

    it("cannot go into a smaller category of a hidden one", async () => {
      const hidden = await app.lists()
      const { id, version } = hidden.categories.find((one) => one.id === food) ?? newEntry()
      await app.removeCategory({ id, version })
      expect(await refusal(app.saveEntry(newEntry({ categoryId: lunch.id })))).toBe(
        "Lunch is hidden now. Pick another one.",
      )
    })
  })

  describe("a change", () => {
    it("moves it from one account to another, and names both", async () => {
      const entry = newEntry()
      await app.saveEntry(entry)
      const saved = await app.saveEntry({ ...entry, version: 1, accountId: bank, amount: 70_00 })
      expect(new Map(saved.balances.map((one) => [one.accountId, one.balance]))).toEqual(
        new Map([
          [card, -1_000_00],
          [bank, 4_830_00],
        ]),
      )
      await app.undo(saved)
      expect(await rowOf(entry.id)).toMatchObject({ accountId: card, amount: 570_00 })
    })

    it("can turn an expense into a transfer", async () => {
      const entry = newEntry()
      await app.saveEntry(entry)
      const move = { kind: "move", accountId: bank, toAccountId: card, categoryId: null } as const
      await app.saveEntry({ ...entry, version: 1, ...move })
      expect(await balanceIn(card)).toBe(-430_00)
      expect(await balanceIn(bank)).toBe(4_330_00)
    })

    it("keeps when it was typed and what is known of it", async () => {
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), accountRow("Second bank", { position: 1 })],
        balanceChecks: [
          checkRow("Main bank", 0, { date: "2026-12-21", checkedAt: 5 }),
          checkRow("Second bank", 0, { date: "2026-12-21", checkedAt: 5 }),
        ],
        categories: startCategories,
        transactions: [
          entryRow("Tea", { enteredAt: 7, assumed: true, nextBill: true, beforeCheck: true }),
        ],
      })
      await app.saveEntry(await edit("Tea", { categoryId: food, note: "Tea" }))
      const known = { enteredAt: 7, assumed: false, nextBill: true }
      expect(await rowOf(idOf("Tea"))).toMatchObject({ ...known, beforeCheck: true })
      // Whether the figure held it already was said about the other account.
      await app.saveEntry(await edit("Tea", { accountId: second, beforeCheck: false }))
      expect(await rowOf(idOf("Tea"))).toMatchObject({
        enteredAt: contextOf().now,
        beforeCheck: false,
        nextBill: false,
      })
    })

    it("that brings an old one to an account checked today takes it off there", async () => {
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), accountRow("Second bank", { position: 1 })],
        balanceChecks: [
          checkRow("Main bank", 1_000_00, { date: "2026-12-25", checkedAt: 5 }),
          checkRow("Second bank", 1_000_00, { date: "2026-12-25", checkedAt: 5 }),
        ],
        categories: startCategories,
        transactions: [entryRow("Tea", { date: "2026-12-25", enteredAt: 3, amount: 100_00 })],
      })
      const moved = { accountId: second, categoryId: food }
      const saved = await app.saveEntry(await edit("Tea", moved))
      expect(new Map(saved.balances.map((one) => [one.accountId, one.balance]))).toEqual(
        new Map([
          [bank, 1_000_00],
          [second, 900_00],
        ]),
      )
      await app.saveEntry(await edit("Tea", { beforeCheck: true }))
      expect(await balanceIn(second)).toBe(1_000_00)
    })

    describe("of a day on which the account was checked after the form was opened", () => {
      const noted = "Main bank was checked in the meantime. Say whether this was before that."
      const look = (amount: number) =>
        app.checkBalance({
          ...{ id: newId(), accountId: bank, date: "2026-12-25", amount, rows: [] },
          ...{ expected: amount - 500_00, missedWithdrawal: null },
        })
      beforeEach(async () => {
        app = await open({
          accountTypes: startTypes,
          accounts: [accountRow("Main bank"), accountRow("Second bank", { position: 1 })],
          balanceChecks: [
            checkRow("Main bank", 1_000_00, { date: "2026-12-25", checkedAt: 5 }),
            checkRow("Second bank", 1_000_00, { date: "2026-12-25", checkedAt: 5 }),
          ],
          categories: startCategories,
          transactions: [entryRow("Tea", { date: "2026-12-24", enteredAt: 3, amount: 100_00 })],
        })
        app.clock.now += 1
        await look(1_500_00)
        app.clock.now += 1
      })
      // The check at 5 is all that the form knew, and it says "No" by itself.
      const typed = (change: Partial<EntryInput> = {}) =>
        newEntry({ accountId: bank, amount: 100_00, seenCheck: 5, ...change })

      it.each([
        ["new", () => typed()],
        [
          "a transfer to it",
          () => typed({ kind: "move", categoryId: null, accountId: second, toAccountId: bank }),
        ],
        [
          "moved to that day",
          () =>
            edit("Tea", { date: "2026-12-25", accountId: bank, categoryId: food, seenCheck: 5 }),
        ],
      ])("is refused, as nobody was asked about that check: %s", async (_, form) => {
        expect(await refusal(app.saveEntry(await form()))).toBe(noted)
        expect(await balanceIn(bank)).toBe(1_500_00)
      })

      it("is stored once somebody has seen it, or has said that an earlier one held it", async () => {
        await app.saveEntry(typed({ seenCheck: app.clock.now - 1 }))
        expect(await balanceIn(bank)).toBe(1_400_00)
        await app.saveEntry(typed({ beforeCheck: true }))
        expect(await balanceIn(bank)).toBe(1_400_00)
      })

      it("is stored where the check makes no difference", async () => {
        await app.saveEntry(typed({ date: "2026-12-24" }))
        await app.saveEntry(typed({ accountId: second }))
        expect([await balanceIn(bank), await balanceIn(second)]).toEqual([1_500_00, 900_00])
      })

      it("brings its answer when it was stored before the check, and only that was lost", async () => {
        const entry = typed({ seenCheck: app.clock.now })
        await app.saveEntry(entry)
        app.clock.now += 1
        await look(1_900_00)
        expect(await app.saveEntry(entry)).toMatchObject({ changeId: null })
      })
    })

    it("keeps a hidden category, and cannot choose another hidden one", async () => {
      await app.saveEntry(await edit("Old pet food", { note: "Pet food", amount: 120_00 }))
      expect(await rowOf(idOf("Old pet food"))).toMatchObject({ categoryId: idOf("Pets") })
      const moved = await edit("Old lunch", { categoryId: idOf("Pets") })
      expect(await refusal(app.saveEntry(moved))).toBe("Pets is hidden now. Pick another one.")
    })

    it("in a closed account that leaves it at zero leaves it closed", async () => {
      const saved = await app.saveEntry(await edit("Old lunch", { note: "Tiffin" }))
      expect(saved).toMatchObject({ reopened: [], balances: [{ accountId: old, balance: 0 }] })
      expect(await app.account("Old bank")).toMatchObject({ closed: true })
    })

    it("in a closed account that is no longer at zero opens it again, and says so", async () => {
      const saved = await app.saveEntry(await edit("Old lunch", { amount: 30_00 }))
      expect(saved).toMatchObject({
        reopened: ["Old bank"],
        balances: [{ accountId: old, balance: 20_00 }],
      })
      expect(await app.account("Old bank")).toMatchObject({ closed: false, balance: 20_00 })
      await app.undo(saved)
      expect(await app.account("Old bank")).toMatchObject({ closed: true, balance: 0 })
    })

    it("is refused while the name of the closed account is taken", async () => {
      app = await open({
        accountTypes: startTypes,
        accounts: [
          accountRow("Old bank", { closedAt: 9 }),
          accountRow("Old bank", { id: idOf("New bank") }),
        ],
        balanceChecks: [
          checkRow("Old bank", 0),
          checkRow("Old bank", 0, { id: idOf("c"), accountId: idOf("New bank") }),
        ],
        categories: startCategories,
        transactions: [entryRow("Tea", { accountId: old, categoryId: food })],
      })
      expect(await refusal(app.saveEntry(await edit("Tea", { amount: 1_00 })))).toBe(
        "You already have an account with that name. Rename that one first.",
      )
    })

    it("is refused when another device has changed or deleted it meanwhile", async () => {
      const [phone, laptop] = [await edit("Old pet food"), await edit("Old pet food")]
      await app.saveEntry({ ...phone, amount: 1_00 })
      await expect(app.saveEntry({ ...laptop, amount: 2_00 })).rejects.toMatchObject({
        code: "conflict",
        message: "This was changed somewhere else in the meantime.",
      })
      await app.removeEntry({ id: phone.id, version: 2 })
      await expect(app.saveEntry({ ...laptop, version: 2 })).rejects.toMatchObject({
        code: "conflict",
        message: "This was deleted somewhere else in the meantime.",
      })
    })
  })

  describe("removing one", () => {
    it("gives the money back, and can be undone", async () => {
      const removed = await app.removeEntry({ id: idOf("Old pet food"), version: 1 })
      expect(removed).toMatchObject({ balances: [{ accountId: bank, balance: 5_000_00 }] })
      expect(await balanceIn(bank)).toBe(5_000_00)
      await app.undo(removed)
      expect(await balanceIn(bank)).toBe(4_900_00)
    })

    it("opens a closed account again that is no longer at zero", async () => {
      const removed = await app.removeEntry({ id: idOf("Old lunch"), version: 1 })
      expect(removed).toMatchObject({ reopened: ["Old bank"] })
      expect(await app.account("Old bank")).toMatchObject({ closed: false, balance: 50_00 })
    })

    it("does nothing when it is gone already", async () => {
      const seen = { id: idOf("Old lunch"), version: 1 }
      await app.removeEntry(seen)
      expect(await refusal(app.removeEntry(seen))).toBe(
        "This was deleted somewhere else in the meantime.",
      )
    })
  })
})
