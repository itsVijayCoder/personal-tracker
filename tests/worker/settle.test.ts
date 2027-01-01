import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { EntryInput } from "../../src/modules/money/domain"
import { openOccurrences, type StoredItem } from "../../src/modules/timeline/domain"
import { AppError } from "../../src/shared/errors"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  settlementRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import type { MoneyApp } from "../memory/money-app"
import type { Start } from "../memory/world"
import { moneyWorlds, refusal } from "./money-worlds"

/*
 * Christmas Day 2026. The internet bill of ₹500 is due on the 22nd and was paid in October and
 * November. The main bank held ₹20,000 on 20 December.
 */

const [bank, savings, loan] = ["Main bank", "Savings", "Bike loan"].map(idOf) as [
  string,
  string,
  string,
]
const bills = categoryOf("Bills").id
const on22nd = { rule: { repeats: "month", every: 1, day: 22 }, startsOn: "2026-10-22" } as const
const internet = itemRow("Internet", { ...on22nd, categoryId: bills })
const due = "2026-12-22"
const oldAmount = "Something else is open by now. Look at the amount and save it again."

const paidDays = ["2026-10-22", "2026-11-22"] as const
const start: Start = {
  accountTypes: startTypes,
  accounts: [
    accountRow("Main bank"),
    cardRow("Everyday card", { position: 1 }),
    accountRow("Savings", { position: 2, typeId: typeOf("Savings").id }),
    accountRow("Bike loan", { position: 3, typeId: typeOf("Loan").id }),
  ],
  balanceChecks: [
    checkRow("Main bank", 20_000_00),
    checkRow("Everyday card", 0),
    checkRow("Savings", 50_000_00),
    checkRow("Bike loan", 0),
  ],
  categories: startCategories,
  items: [internet],
  transactions: paidDays.map((date) =>
    entryRow(`Internet paid ${date}`, { itemId: internet.id, amount: 500_00, date }),
  ),
  settlements: paidDays.map((date) => settlementRow("Internet", date)),
}
/** The same with other items, and nothing settled yet. */
const having = (...items: StoredItem[]): Start => ({
  ...start,
  items,
  transactions: [],
  settlements: [],
})

const entryFor = (change: Partial<EntryInput> = {}): EntryInput => ({
  id: newId(),
  version: 0,
  kind: "out",
  accountId: bank,
  toAccountId: null,
  amount: 512_00,
  date: "2026-12-23",
  note: "",
  categoryId: bills,
  beforeCheck: false,
  toBeforeCheck: false,
  ...change,
})

/** What a browser does when something else was stored in the same moment. */
const again = async <T>(run: () => Promise<T>): Promise<T> => {
  try {
    return await run()
  } catch (error) {
    if (error instanceof AppError && error.code === "busy") return again(run)
    throw error
  }
}

describe.each(moneyWorlds)("settling a date, in %s", (_, open) => {
  let app: MoneyApp
  beforeEach(async () => {
    app = await open(start)
  })
  const held = async (name = "Main bank") => (await app.account(name)).balance
  const openDates = async (until: EntryInput["date"] = "2027-01-22") => {
    const { items, today } = await app.snapshot()
    return items.flatMap((state) => openOccurrences(state, today, until).map((one) => one.due))
  }
  const settled = async (date: string) =>
    (await app.rows("settlements")).filter((row) => row.date === date)
  /** The entries of December, which are not those of the start. */
  const entries = async () =>
    (await app.rows("transactions")).filter(({ date }) => date >= "2026-12-01")
  const pay = (entry?: EntryInput) =>
    app.settle({ itemId: internet.id, date: due, result: "paid", ...(entry && { entry }) })
  const say = (result: "skipped" | "reopened") =>
    app.settle({ itemId: internet.id, date: due, result })

  describe("as paid", () => {
    it("makes the entry, dated the day it left, and no date is open for it", async () => {
      expect(await openDates()).toEqual([due, "2027-01-22"])
      const entry = entryFor()
      const saved = await pay(entry)
      expect(saved.balances).toEqual([{ accountId: bank, balance: 19_488_00 }])
      expect(await entries()).toMatchObject([
        { id: entry.id, date: "2026-12-23", itemId: internet.id, assumed: false, amount: 512_00 },
      ])
      expect(await settled(due)).toMatchObject([{ result: "paid", transactionId: entry.id }])
      expect(await openDates()).toEqual(["2027-01-22"])
      expect(await held()).toBe(19_488_00)
      // The bill itself stays what it was.
      expect(await app.rows("items")).toMatchObject([{ amount: 500_00, version: 1 }])
    })

    it("keeps its category, though nobody can pick that any more", async () => {
      app = await open({
        ...start,
        categories: startCategories.map((one) =>
          one.id === bills ? { ...one, hidden: true } : one,
        ),
      })
      await pay(entryFor())
      expect(await entries()).toMatchObject([{ categoryId: bills }])
      const other = entryFor({ date: "2026-12-24", notFor: [internet.id] })
      expect(await refusal(app.saveEntry(other))).toBe("Bills is hidden now. Pick another one.")
    })

    it("can be undone, the entry and the date together", async () => {
      const saved = await pay(entryFor())
      await app.undo(saved)
      expect(await entries()).toEqual([])
      expect(await settled(due)).toEqual([])
      expect(await openDates()).toEqual([due, "2027-01-22"])
      expect(await held()).toBe(20_000_00)
    })

    it("takes the amount and the day of the bill when nobody says another", async () => {
      await pay()
      expect(await entries()).toMatchObject([
        { amount: 500_00, date: due, note: "Internet", categoryId: bills, assumed: false },
      ])
    })

    it("early is dated today", async () => {
      await app.settle({ itemId: internet.id, date: "2027-01-22", result: "paid" })
      expect(await entries()).toMatchObject([{ date: "2026-12-25" }])
      expect(await openDates()).toEqual([due])
    })

    it("is stored once when the request comes twice, as the answer to the first was lost", async () => {
      const entry = entryFor()
      await pay(entry)
      expect(await pay(entry)).toEqual({
        changeId: null,
        balances: [{ accountId: bank, balance: 19_488_00 }],
        reopened: [],
        emptied: [],
      })
      expect(await pay()).toMatchObject({ changeId: null })
      expect(await entries()).toHaveLength(1)
    })

    it("is refused when the same entry comes again with something else in it", async () => {
      const entry = entryFor()
      await pay(entry)
      expect(await refusal(pay({ ...entry, amount: 900_00 }))).toBe(
        "This was saved already, and was changed since. You will find it under All entries.",
      )
    })

    it("is refused when somebody has paid it with another entry", async () => {
      await pay(entryFor())
      expect(await refusal(pay(entryFor()))).toBe(
        "This was paid already. You will find it under All entries.",
      )
      expect(await entries()).toHaveLength(1)
    })

    it("links an entry that is there already", async () => {
      const entry = entryFor()
      await app.saveEntry({ ...entry, notFor: [internet.id] })
      await pay({ ...entry, version: 1, amount: 520_00 })
      expect(await entries()).toMatchObject([{ id: entry.id, amount: 520_00, itemId: internet.id }])
      expect(await held()).toBe(19_480_00)
      expect(await openDates()).toEqual(["2027-01-22"])

      const january = { itemId: internet.id, date: "2027-01-22", result: "paid" } as const
      const same = { ...entry, amount: 520_00, version: 2 }
      expect(await refusal(app.settle({ ...january, entry: same }))).toBe(
        "This entry pays something else already.",
      )
    })

    it("is not spent today, as the bill was set aside before", async () => {
      await pay(entryFor({ date: "2026-12-25" }))
      expect((await app.snapshot()).everydayToday).toEqual({})
    })

    it.each<[string, Partial<EntryInput>, string]>([
      [
        "an entry of another kind",
        { kind: "in", categoryId: categoryOf("Salary").id },
        "This entry is not of the kind that it pays.",
      ],
      ["a day to come", { date: "2026-12-26" }, "This day is still to come."],
      ["no category", { categoryId: null }, "Pick a category."],
    ])("refuses %s", async (_case, change, message) => {
      expect(await refusal(pay(entryFor(change)))).toBe(message)
      expect(await entries()).toEqual([])
    })

    it("refuses a transfer that goes to another account than the item", async () => {
      const move = { entryKind: "move", label: "move", categoryId: null } as const
      const saving = itemRow("Saving", { ...on22nd, ...move, toAccountId: savings })
      app = await open(having(saving))
      const elsewhere = entryFor({ kind: "move", toAccountId: loan, categoryId: null })
      const paid = { itemId: saving.id, date: due, result: "paid", entry: elsewhere } as const
      expect(await refusal(app.settle(paid))).toBe(
        "This entry goes to another account than what it pays.",
      )
    })

    it("refuses a day that is none of its days", async () => {
      const wrong = { itemId: internet.id, date: "2026-12-21", result: "paid" } as const
      expect(await refusal(app.settle(wrong))).toBe("It does not happen on this day.")
    })
  })

  describe("as not paid yet", () => {
    it("opens it again, and time never settles it", async () => {
      await app.assumeBills()
      expect(await entries()).toMatchObject([{ assumed: true }])
      const saved = await say("reopened")
      expect(await entries()).toEqual([])
      expect(await settled(due)).toMatchObject([{ result: "reopened", transactionId: null }])
      app.clock.today = "2026-12-30"
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      expect(await openDates()).toEqual([due, "2027-01-22"])

      app.clock.today = "2026-12-25"
      await app.undo(saved)
      expect(await entries()).toMatchObject([{ assumed: true }])
      expect(await settled(due)).toMatchObject([{ result: "paid" }])
    })

    it("holds for one that was not assumed yet, and it can be paid later", async () => {
      await say("reopened")
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      expect(await say("reopened")).toMatchObject({ changeId: null })
      await pay(entryFor())
      expect(await settled(due)).toMatchObject([{ result: "paid" }])
      expect(await openDates()).toEqual(["2027-01-22"])
    })
  })

  describe("as skipped", () => {
    it("leaves nothing to pay, and it never returns", async () => {
      await say("skipped")
      expect(await openDates()).toEqual(["2027-01-22"])
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      expect(await say("skipped")).toMatchObject({ changeId: null })
      const over = "This one was skipped, so it does not come back."
      expect(await refusal(say("reopened"))).toBe(over)
      expect(await refusal(pay())).toBe(over)
      expect(await entries()).toEqual([])
    })

    it.each(["skipped", "reopened"] as const)(
      "is refused, as %s, by a device that has not seen the real payment",
      async (result) => {
        await pay(entryFor())
        expect(await refusal(say(result))).toBe(
          "This was paid already. You will find it under All entries.",
        )
        expect(await held()).toBe(19_488_00)
        expect(await settled(due)).toMatchObject([{ result: "paid" }])
      },
    )

    it("takes away the payment that was assumed", async () => {
      await app.assumeBills()
      expect(await held()).toBe(19_500_00)
      const saved = await say("skipped")
      expect(await entries()).toEqual([])
      expect(saved.balances).toEqual([{ accountId: bank, balance: 20_000_00 }])
    })
  })

  describe("by the time that has passed", () => {
    it("takes a bill as paid the day after it was due, once", async () => {
      app.clock.today = due
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      app.clock.today = "2026-12-23"
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      expect(await entries()).toMatchObject([
        { date: due, amount: 500_00, assumed: true, itemId: internet.id, note: "Internet" },
      ])
      expect(await openDates()).toEqual(["2027-01-22"])
    })

    it("catches up on every date that was missed", async () => {
      app = await open(having(internet))
      expect(await app.assumeBills()).toEqual({ settled: 3 })
      expect((await app.rows("transactions")).map(({ date }) => date).sort()).toEqual([
        ...["2026-10-22", "2026-11-22", "2026-12-22"],
      ])
      // Those before the last check of the bank were in its figure already.
      expect(await held()).toBe(19_500_00)
    })

    it("does a part of a long list at a time", async () => {
      app = await open(
        having(
          ...["One", "Two", "Three", "Four", "Five", "Six"].map((name) =>
            itemRow(name, { ...on22nd, categoryId: bills }),
          ),
        ),
      )
      expect(await app.assumeBills()).toEqual({ settled: 15 })
      expect(await app.assumeBills()).toEqual({ settled: 3 })
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      expect(await app.rows("transactions")).toHaveLength(18)
    })

    it("never takes income or money from an account that does not count as arrived", async () => {
      const salary = itemRow("Salary", {
        ...on22nd,
        ...({ entryKind: "in", label: "income", isMainIncome: true } as const),
        categoryId: categoryOf("Salary").id,
      })
      const back = { entryKind: "move", label: "move", categoryId: null } as const
      const fromSavings = itemRow("From savings", {
        ...{ ...on22nd, ...back, accountId: savings, toAccountId: bank },
      })
      const toSavings = itemRow("To savings", {
        ...{ ...on22nd, ...back, toAccountId: savings, startsOn: due },
      })
      app = await open(having(salary, fromSavings, toSavings))
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect(await entries()).toMatchObject([{ itemId: toSavings.id, toAccountId: savings }])

      // A person settles it, with what really came.
      const came = entryFor({ kind: "in", amount: 80_500_00, categoryId: categoryOf("Salary").id })
      await app.settle({ itemId: salary.id, date: due, result: "paid", entry: came })
      expect(await held()).toBe(20_000_00 - 500_00 + 80_500_00)
    })
  })

  describe("with the real payment after one was assumed", () => {
    it.each([
      ["earlier", "2026-12-21"],
      ["later", "2026-12-24"],
    ] as const)("%s, replaces it", async (_when, date) => {
      await app.assumeBills()
      const entry = entryFor({ date })
      const saved = await pay(entry)
      expect(await entries()).toMatchObject([{ id: entry.id, assumed: false, date }])
      expect(await held()).toBe(19_488_00)
      expect(saved.balances).toEqual([{ accountId: bank, balance: 19_488_00 }])
      expect(await openDates()).toEqual(["2027-01-22"])

      await app.undo(saved)
      expect(await entries()).toMatchObject([{ assumed: true, amount: 500_00 }])
      expect(await held()).toBe(19_500_00)
    })

    it("that is only looked at and saved is not assumed any more", async () => {
      await app.assumeBills()
      const [guess] = await entries()
      await app.saveEntry(entryFor({ id: guess?.id ?? "", version: 1, date: due }))
      expect(await entries()).toMatchObject([{ assumed: false, amount: 512_00 }])
      expect(await settled(due)).toMatchObject([{ result: "paid", transactionId: guess?.id }])
      expect(await refusal(pay(entryFor()))).toMatch(/^This was paid already/)
    })
  })

  it("the job and a person at the same moment leave one entry", async () => {
    for (let round = 0; round < 5; round++) {
      app = await open(start)
      const entry = entryFor()
      await Promise.all(
        round % 2 === 0
          ? [again(() => app.assumeBills()), again(() => pay(entry))]
          : [again(() => pay(entry)), again(() => app.assumeBills())],
      )
      expect(await entries()).toMatchObject([{ id: entry.id, assumed: false }])
      expect(await settled(due)).toMatchObject([{ result: "paid", transactionId: entry.id }])
      expect(await held()).toBe(19_488_00)
    }
  })

  it("two devices at the same moment leave one entry, and one of them is told", async () => {
    const [phone, laptop] = [entryFor(), entryFor({ amount: 530_00 })]
    const said = await Promise.all([
      refusal(again(() => pay(phone))),
      refusal(again(() => pay(laptop))),
    ])
    expect(said.toSorted()).toEqual([
      "This was paid already. You will find it under All entries.",
      "stored",
    ])
    expect(await entries()).toHaveLength(1)
  })

  describe("the entry of a bill", () => {
    let entry: EntryInput
    beforeEach(async () => {
      entry = entryFor()
      await pay(entry)
    })
    const seen = () => ({ id: entry.id, version: 1 })

    it("keeps its bill when its amount changes, and the item keeps its own", async () => {
      await app.saveEntry({ ...entry, version: 1, amount: 480_00 })
      expect(await entries()).toMatchObject([{ amount: 480_00, itemId: internet.id }])
      expect(await app.rows("items")).toMatchObject([{ amount: 500_00 }])
      expect(await openDates()).toEqual(["2027-01-22"])
    })

    it("says which date it paid", async () => {
      expect(await app.entry({ id: entry.id })).toMatchObject({ entry: { id: entry.id }, due })
    })

    it("asks what becomes of the bill before it is deleted", async () => {
      expect(await refusal(app.removeEntry(seen()))).toBe(
        "It paid Internet. Say whether that has not gone out yet, or is skipped.",
      )
      expect(await entries()).toHaveLength(1)
    })
    it("is deleted as not gone out yet, which opens the bill", async () => {
      const saved = await app.removeEntry({ ...seen(), bill: "reopened" })
      expect(await entries()).toEqual([])
      expect(await openDates()).toEqual([due, "2027-01-22"])
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      await app.undo(saved)
      expect(await entries()).toHaveLength(1)
      expect(await openDates()).toEqual(["2027-01-22"])
    })
    it("is deleted as skipped, which leaves nothing open", async () => {
      await app.removeEntry({ ...seen(), bill: "skipped" })
      expect(await entries()).toEqual([])
      expect(await settled(due)).toMatchObject([{ result: "skipped" }])
      expect(await openDates()).toEqual(["2027-01-22"])
    })

    it("asks the same when it becomes something else", async () => {
      const move = { kind: "move", toAccountId: savings, categoryId: null, version: 1 } as const
      const changed = { ...entry, ...move }
      expect(await refusal(app.saveEntry(changed))).toBe(
        "It paid Internet. Say whether that has not gone out yet, or is skipped.",
      )
      await app.saveEntry({ ...changed, bill: "reopened" })
      expect(await entries()).toMatchObject([{ kind: "move", itemId: null }])
      expect(await settled(due)).toMatchObject([{ result: "reopened", transactionId: null }])
    })
  })

  describe("a loan", () => {
    const payment = itemRow("Bike loan", {
      ...({ entryKind: "move", label: "loan", toAccountId: loan, amount: 4_000_00 } as const),
      ...on22nd,
      startsOn: due,
    })
    const owing = (amount: number): Start => ({
      ...having(payment),
      balanceChecks: [checkRow("Main bank", 20_000_00), checkRow("Bike loan", -amount)].concat([
        checkRow("Everyday card", 0),
        checkRow("Savings", 0),
      ]),
    })

    it("is paid with no more than what is owed", async () => {
      app = await open(owing(1_500_00))
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect(await entries()).toMatchObject([{ kind: "move", amount: 1_500_00 }])
      expect(await held("Bike loan")).toBe(0)
      app.clock.today = "2027-02-01"
      expect(await app.assumeBills()).toEqual({ settled: 0 })
    })

    /** Borrows from it again on a day. */
    const borrow = (amount: number, date: EntryInput["date"]) =>
      app.saveEntry(
        entryFor({
          ...{ kind: "move", accountId: loan, toAccountId: bank, categoryId: null },
          ...{ amount, date },
        }),
      )

    it("takes nothing for the days on which nothing was owed, once it is borrowed from again", async () => {
      app = await open(owing(1_500_00))
      for (const day of ["2026-12-23", "2027-01-23", "2027-02-23"] as const) {
        app.clock.today = day
        await app.assumeBills()
      }
      app.clock.today = "2027-03-10"
      await borrow(1_000_00, "2027-03-10")
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      expect(await held("Bike loan")).toBe(-1_000_00)
      app.clock.today = "2027-03-23"
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect((await entries()).filter(({ assumed }) => assumed)).toMatchObject([
        { date: due, amount: 1_500_00 },
        { date: "2027-03-22", amount: 1_000_00 },
      ])
    })

    it("takes what was owed on such a day after all, as somebody says later", async () => {
      app = await open(owing(1_500_00))
      await app.assumeBills()
      app.clock.today = "2027-02-23"
      await borrow(1_000_00, "2027-01-25")
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect((await entries()).filter(({ assumed }) => assumed)).toMatchObject([
        { date: due, amount: 1_500_00 },
        { date: "2027-02-22", amount: 1_000_00 },
      ])
    })

    it("that is cleared cannot be paid without an entry", async () => {
      app = await open(owing(0))
      const paid = { itemId: payment.id, date: due, result: "paid" } as const
      expect(await refusal(app.settle(paid))).toBe("Nothing is owed on it any more.")
    })

    describe("with interest", () => {
      /** ₹1,000 on 20 December, and 1% a month from the 22nd on. */
      const lent = (): Start => {
        const { items = [], ...others } = owing(1_000_00)
        return { ...others, items: items.map((item) => ({ ...item, rateBps: 12_00 })) }
      }

      it("takes what was owed on the day of a payment that is recorded late", async () => {
        app = await open(lent())
        app.clock.today = "2027-01-25"
        await app.settle({ itemId: payment.id, date: due, result: "paid" })
        expect(await entries()).toMatchObject([{ amount: 1_000_66, date: due }])
        expect(await held("Bike loan")).toBe(0)
      })

      it("refuses the amount of today for a day before, unless somebody typed it", async () => {
        app = await open(lent())
        app.clock.today = "2027-01-25"
        const paid = { itemId: payment.id, date: due, result: "paid" } as const
        const to = { kind: "move", accountId: bank, toAccountId: loan, categoryId: null } as const
        const fills = payment.id
        const on = (amount: number, date: EntryInput["date"]) =>
          entryFor({ ...to, amount, date, fills })
        expect(await refusal(app.settle({ ...paid, entry: on(1_010_67, due) }))).toBe(oldAmount)
        await app.settle({ ...paid, entry: on(1_000_00, "2026-12-21") })
        expect(await held("Bike loan")).toBe(0)
      })
    })

    describe("with an entry from a screen that knows less", () => {
      const last = (change: Partial<EntryInput> = {}) =>
        entryFor({
          ...{ kind: "move", accountId: bank, toAccountId: loan, categoryId: null },
          ...{ amount: 500_00, date: due, ...change },
        })
      const paid = { itemId: payment.id, date: due, result: "paid" } as const
      const filled = (entry: EntryInput) => ({ ...entry, fills: payment.id })

      it("takes nothing once it is cleared", async () => {
        app = await open(owing(0))
        expect(await refusal(app.settle({ ...paid, entry: last() }))).toBe(
          "Nothing is owed on it any more.",
        )
        expect(await entries()).toEqual([])
      })

      it("takes all of one that was in the figure of nothing already", async () => {
        const start = owing(0)
        app = await open({
          ...start,
          balanceChecks: (start.balanceChecks ?? []).map((check) =>
            check.accountId === loan ? checkRow("Bike loan", 0, { date: "2026-12-23" }) : check,
          ),
        })
        app.clock.today = "2026-12-23"
        const entry = last({ amount: 4_000_00, date: "2026-12-23", toBeforeCheck: true })
        await app.settle({ ...paid, entry: filled(entry) })
        expect(await entries()).toMatchObject([{ amount: 4_000_00, toBeforeCheck: true }])
        expect(await held("Bike loan")).toBe(0)
        expect(await held("Main bank")).toBe(16_000_00)
      })

      it("takes no more than is owed, unless somebody typed the amount", async () => {
        app = await open(owing(200_00))
        const entry = last()
        expect(await refusal(app.settle({ ...paid, entry: filled(entry) }))).toBe(oldAmount)
        expect(await entries()).toEqual([])
        await app.settle({ ...paid, entry })
        expect(await entries()).toMatchObject([{ amount: 500_00 }])
        // The same once more, when no answer came.
        await app.settle({ ...paid, entry: filled(entry) })
        expect(await entries()).toHaveLength(1)
      })

      it("takes the place of one that was assumed, though that cleared it", async () => {
        app = await open(owing(500_00))
        await app.assumeBills()
        expect(await held("Bike loan")).toBe(0)
        await app.settle({ ...paid, entry: filled(last()) })
        expect(await entries()).toMatchObject([{ amount: 500_00, assumed: false }])
        expect(await held("Bike loan")).toBe(0)
      })
    })

    it.each(["without an entry", "with one that a screen filled in"])(
      "takes nothing of what was borrowed after the day of the payment, %s",
      async (how) => {
        app = await open(owing(500_00))
        app.clock.today = "2027-01-04"
        const move = { kind: "move", categoryId: null, amount: 500_00 } as const
        await app.saveEntry(
          entryFor({ ...move, accountId: loan, toAccountId: bank, date: "2027-01-04" }),
        )
        const paid = { itemId: payment.id, date: due, result: "paid" } as const
        if (how === "without an entry") await app.settle(paid)
        else {
          const to = { ...move, accountId: bank, toAccountId: loan, date: due } as const
          const filled = (amount: number) => ({
            ...paid,
            entry: entryFor({ ...to, amount, fills: payment.id }),
          })
          expect(await refusal(app.settle(filled(1_000_00)))).toBe(oldAmount)
          await app.settle(filled(500_00))
        }
        expect(await held("Bike loan")).toBe(-500_00)
      },
    )

    it("that was checked at zero since takes the real payment only for its old day", async () => {
      const assumed = entryRow("Loan guess", {
        ...{ kind: "move", accountId: bank, toAccountId: loan, amount: 500_00, date: due },
        ...{ assumed: true, itemId: payment.id },
      })
      const { balanceChecks = [], ...others } = owing(500_00)
      app = await open({
        ...others,
        transactions: [assumed],
        settlements: [settlementRow("Bike loan", due, { transactionId: assumed.id })],
        balanceChecks: [
          ...balanceChecks.filter(({ accountId }) => accountId !== loan),
          checkRow("Bike loan", 0, { date: "2026-12-23" }),
        ],
      })
      const paid = (date: EntryInput["date"]) => ({
        ...({ itemId: payment.id, date: due, result: "paid" } as const),
        entry: entryFor({
          ...{ kind: "move", accountId: bank, toAccountId: loan, categoryId: null },
          ...{ amount: 500_00, date },
        }),
      })
      expect(await refusal(app.settle(paid("2026-12-24")))).toBe("Nothing is owed on it any more.")
      await app.settle(paid(due))
      expect(await entries()).toMatchObject([{ assumed: false, date: due }])
      expect(await held("Bike loan")).toBe(0)
    })

    it.each(["skipped", "reopened"] as const)(
      "can be closed when all that happened was that a date was %s",
      async (result) => {
        app = await open(owing(0))
        await app.settle({ itemId: payment.id, date: due, result })
        const { id, version } = await app.account("Bike loan")
        const closed = await app.closeAccount({ id, version, insteadId: null })
        expect(closed).toMatchObject({ deleted: false })
        expect(await app.account("Bike loan")).toMatchObject({ closed: true })
      },
    )

    it("that is closed has no open date, and its next one when it comes back", async () => {
      app = await open(owing(1_500_00))
      await app.assumeBills()
      const { id, version } = await app.account("Bike loan")
      await app.closeAccount({ id, version, insteadId: null })
      expect(await openDates()).toEqual([])
      await app.reopenAccount({ id, version: version + 1 })
      expect(await openDates()).toEqual(["2027-01-22"])
      expect((await app.account("Bike loan")).loan?.paymentDay).toBe(22)
    })
  })
})

it("the real payment for an assumed one stays within the statements of one request", async () => {
  const [, open] = moneyWorlds[0]
  const app = await open(start)
  await app.assumeBills()
  const batch = vi.spyOn(env.DB, "batch")
  await app.settle({ itemId: internet.id, date: due, result: "paid", entry: entryFor() })
  const sent = batch.mock.calls.reduce((sum, [statements]) => sum + statements.length, 0)
  batch.mockRestore()
  // The access check takes two more.
  expect(sent).toBeLessThanOrEqual(18)
})
