import { beforeEach, describe, expect, it } from "vitest"
import type { ItemInput, StoredItem } from "../../src/modules/timeline/domain"
import { openOccurrences, repeatingIn, safeToSpend } from "../../src/modules/timeline/domain"
import type { DateKey } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  formOf,
  entryRow,
  idOf,
  itemRow,
  personRow,
  settlementRow,
  startCategories,
  startTypes,
  typeOf,
  useRow,
} from "../fixtures/lists"
import type { MoneyApp } from "../memory/money-app"
import type { Start } from "../memory/world"
import { moneyWorlds, refusal } from "./money-worlds"

/* Christmas Day 2026. The rent of ₹22,000 is due on the 5th, and was paid in October, November and
 * December. */

const [bank, card] = [idOf("Main bank"), idOf("Everyday card")]
const house = categoryOf("House").id
const paidDays = ["2026-10-05", "2026-11-05", "2026-12-05"] as const
const rent = itemRow("Rent", { amount: 22_000_00, categoryId: house })

const start: Start = {
  accountTypes: startTypes,
  accounts: [
    accountRow("Main bank"),
    cardRow("Everyday card", { position: 1 }),
    accountRow("Savings", { position: 2, typeId: typeOf("Savings").id }),
    accountRow("Bike loan", { position: 3, typeId: typeOf("Loan").id }),
    accountRow("Car loan", { position: 5, typeId: typeOf("Loan").id }),
    personRow("Ravi"),
  ],
  balanceChecks: ["Main bank", "Everyday card", "Savings", "Bike loan", "Car loan", "Ravi"].map(
    (name) => checkRow(name, 0),
  ),
  categories: startCategories,
  items: [rent],
  transactions: paidDays.map((date) =>
    entryRow(`Rent paid ${date}`, { itemId: rent.id, amount: 22_000_00, date }),
  ),
  settlements: paidDays.map((date) => settlementRow("Rent", date)),
}

const newItem = (change: Partial<ItemInput> = {}): ItemInput => ({
  ...formOf(itemRow("Internet", { categoryId: categoryOf("Bills").id }), "2027-01-05"),
  id: newId(),
  version: 0,
  ...change,
})

const betweenLoans = {
  ...({ entryKind: "move", label: "move", categoryId: null } as const),
  ...{ accountId: idOf("Bike loan"), toAccountId: idOf("Car loan") },
}
const income = {
  ...({ entryKind: "in", label: "income", categoryId: categoryOf("Salary").id } as const),
  toAccountId: null,
}
const once = { rule: { repeats: "once" } } as const
const onItsDay = "Money between two loans is recorded on the day it moves."

describe.each(moneyWorlds)("what repeats, in %s", (_, open) => {
  let app: MoneyApp
  beforeEach(async () => {
    app = await open(start)
  })
  const items = () => app.rows("items")
  const rowsOf = async (name: string) =>
    (await items())
      .filter((row) => row.name === name)
      .sort((a, b) => a.startsOn.localeCompare(b.startsOn))
  /** The dates that are still to come, up to a day, with their amounts. */
  const ahead = async (until: ItemInput["startsOn"]) => {
    const { items: states, today } = await app.snapshot()
    return states
      .flatMap((state) =>
        openOccurrences(state, today, until).map(({ due }) => [due, state.item.amount] as const),
      )
      .sort(([a], [b]) => a.localeCompare(b))
  }

  /** The rent of a day was paid today, and then it had not gone out. */
  const notOutYet = async (date: DateKey) => {
    await app.settle({ itemId: rent.id, date, result: "paid" })
    const early = (await app.rows("transactions")).find((one) => one.date === app.clock.today)
    if (early === undefined) throw new Error("not paid")
    await app.removeEntry({ id: early.id, version: early.version, bill: "reopened" })
  }

  describe("a new one", () => {
    it("is on its days from the first one on, and Undo takes it away", async () => {
      const saved = await app.saveItem(newItem({ startsOn: "2027-01-05" }))
      expect(await rowsOf("Internet")).toMatchObject([
        { startsOn: "2027-01-05", endsOn: null, status: "active", version: 1 },
      ])
      expect((await ahead("2027-02-10")).filter(([, amount]) => amount === 500_00)).toEqual([
        ["2027-01-05", 500_00],
        ["2027-02-05", 500_00],
      ])
      await app.undo(saved)
      expect(await rowsOf("Internet")).toEqual([])
    })

    it("that is sent twice is there once", async () => {
      const input = newItem()
      await app.saveItem(input)
      expect(await app.saveItem(input)).toMatchObject({ changeId: null })
      expect(await rowsOf("Internet")).toHaveLength(1)
    })

    it("can happen once, on a day ahead", async () => {
      const once = { rule: { repeats: "once" }, startsOn: "2027-01-12" } as const
      await app.saveItem(newItem({ ...once, amount: 12_000_00 }))
      expect(await ahead("2027-01-31")).toEqual([
        ["2027-01-05", 22_000_00],
        ["2027-01-12", 12_000_00],
      ])
    })

    it("in a trial is charged when the trial ends", async () => {
      const trial = { trialEnds: "2027-01-09", tracksUse: true } as const
      const rule = { repeats: "month", every: 1, day: 9 } as const
      await app.saveItem(newItem({ ...trial, label: "subscription", rule, startsOn: "2027-01-09" }))
      expect((await ahead("2027-02-10")).filter(([, amount]) => amount === 500_00)).toEqual([
        ["2027-01-09", 500_00],
        ["2027-02-09", 500_00],
      ])
    })

    it.each<[string, Partial<ItemInput>, string]>([
      [
        "on a day that has passed",
        { startsOn: "2026-12-05" },
        "This day is over. Choose today or a day to come.",
      ],
      ["in ten years", { startsOn: "2037-01-05" }, "Choose a day within the next ten years."],
      ["without a category", { categoryId: null }, "Pick a category."],
      [
        "in a category of the other kind",
        { categoryId: categoryOf("Salary").id },
        "Salary is for income. Pick another one.",
      ],
      [
        "from an account that is not there",
        { accountId: idOf("Nowhere") },
        "This account is not there any more. Choose another one.",
      ],
      [
        "to the account it leaves",
        { entryKind: "move", label: "move", toAccountId: bank, categoryId: null },
        "Choose two different accounts.",
      ],
      ["between two loans, on a day ahead", { ...betweenLoans, ...once }, onItsDay],
      ["between two loans, again and again", betweenLoans, onItsDay],
    ])("%s is refused", async (_case, change, message) => {
      expect(await refusal(app.saveItem(newItem(change)))).toBe(message)
      expect(await items()).toHaveLength(1)
    })
  })

  describe("money between two loans", () => {
    const [loan, other] = [idOf("Bike loan"), idOf("Car loan")]
    const entry = {
      ...({ id: newId(), version: 0, kind: "move", accountId: loan, toAccountId: other } as const),
      ...({ amount: 500_00, date: "2026-12-25", note: "", categoryId: null } as const),
      ...{ beforeCheck: false, toBeforeCheck: false },
    }

    it("is stored on its day, and not with a plan to repeat it", async () => {
      const input = { ...newItem(betweenLoans), entry, id: entry.id }
      expect(await refusal(app.saveItem(input))).toBe(onItsDay)
      expect(await app.rows("transactions")).toHaveLength(paidDays.length)
      await app.saveEntry(entry)
      expect(await app.rows("transactions")).toHaveLength(paidDays.length + 1)
    })

    it.each([
      ["its target", { accountId: loan, toAccountId: bank }],
      ["who gives it", { accountId: bank, toAccountId: other }],
    ])("is nothing that a plan becomes by a change of %s", async (_case, sides) => {
      const input = newItem({ ...betweenLoans, ...sides, ...once })
      await app.saveItem(input)
      const [row] = await rowsOf("Internet")
      const change = { ...input, version: row?.version ?? 0, ...betweenLoans, ...once }
      expect(await refusal(app.saveItem(change))).toBe(onItsDay)
      expect(await rowsOf("Internet")).toEqual([row])
    })

    it.each<[string, Partial<ItemInput>]>([
      ["a bill that it pays", { entryKind: "out", label: "bill", accountId: loan }],
      ["income of it", { ...income, accountId: loan }],
      ["a transfer from it", { ...betweenLoans, toAccountId: bank }],
      ["a transfer to it", { ...betweenLoans, accountId: bank, toAccountId: loan }],
      ["what it pays to a card", { ...betweenLoans, toAccountId: card }],
      ["what it pays to a person", { ...betweenLoans, toAccountId: idOf("Ravi") }],
    ])("is all that a loan has no plan for: %s is stored", async (_case, change) => {
      await app.saveItem(newItem(change))
      await app.saveItem(newItem({ ...change, ...once }))
      expect(await rowsOf("Internet")).toHaveLength(2)
    })

    it("is changed by nobody where it is planned already, and can be ended", async () => {
      const row = itemRow("Between", { ...betweenLoans, amount: 500_00, startsOn: "2027-01-05" })
      app = await open({ ...start, items: [rent, row] })
      const later = { ...formOf(row, "2027-02-05"), amount: 600_00 }
      expect(await refusal(app.saveItem(later))).toBe(onItsDay)
      await app.endItem({ id: row.id, version: row.version })
      expect((await ahead("2027-03-01")).filter(([, amount]) => amount !== rent.amount)).toEqual([])
    })
  })

  describe("a change", () => {
    it("of the amount holds from the next date, and leaves the past months", async () => {
      const saved = await app.saveItem({ ...formOf(rent, "2027-01-05"), amount: 23_000_00 })
      const [before, after] = await rowsOf("Rent")
      expect(before).toMatchObject({ id: rent.id, amount: 22_000_00, endsOn: "2027-01-04" })
      expect(after).toMatchObject({ amount: 23_000_00, startsOn: "2027-01-05", endsOn: null })
      expect(after?.seriesId).toBe(rent.seriesId)
      expect(await ahead("2027-02-05")).toEqual([
        ["2027-01-05", 23_000_00],
        ["2027-02-05", 23_000_00],
      ])

      // Undo brings back both halves.
      await app.undo(saved)
      expect(await rowsOf("Rent")).toMatchObject([{ amount: 22_000_00, endsOn: null }])
      expect(await ahead("2027-01-05")).toEqual([["2027-01-05", 22_000_00]])
    })

    it("of the name or the category alone stays the same item", async () => {
      const change = { name: "Flat", categoryId: categoryOf("Bills").id }
      await app.saveItem({ ...formOf(rent, "2027-01-05"), ...change })
      expect(await items()).toMatchObject([{ id: rent.id, ...change, endsOn: null }])
    })

    it("that changes nothing stores nothing", async () => {
      expect(await app.saveItem(formOf(rent, "2027-01-05"))).toMatchObject({ changeId: null })
      expect(await app.revision()).toBe(0)
    })

    it("that is sent twice, as its answer was lost, is made once", async () => {
      const input = { ...formOf(rent, "2027-01-05"), amount: 23_000_00 }
      await app.saveItem(input)
      expect(await app.saveItem(input)).toMatchObject({ changeId: null })
      expect(await rowsOf("Rent")).toHaveLength(2)
    })

    it("to an earlier day of the same month is charged once in that month", async () => {
      const rule = { repeats: "month", every: 1, day: 2 } as const
      await app.saveItem({ ...formOf(rent, "2027-01-02"), rule })
      expect(await ahead("2027-02-28")).toEqual([
        ["2027-01-02", 22_000_00],
        ["2027-02-02", 22_000_00],
      ])
    })

    it("of the day of a bill that is due today moves that bill", async () => {
      app = await open({
        ...start,
        items: [{ ...rent, startsOn: "2026-10-25", rule: { repeats: "month", every: 1, day: 25 } }],
        transactions: [],
        settlements: [
          settlementRow("Rent", "2026-10-25", { result: "skipped" }),
          settlementRow("Rent", "2026-11-25", { result: "skipped" }),
        ],
      })
      const [row] = await rowsOf("Rent")
      if (row === undefined) throw new Error("no rent")
      const rule = { repeats: "month", every: 1, day: 28 } as const
      await app.saveItem({ ...formOf(row, "2026-12-28"), rule })
      expect(await ahead("2027-01-30")).toEqual([
        ["2026-12-28", 22_000_00],
        ["2027-01-28", 22_000_00],
      ])
    })

    it("leaves a bill that is overdue as it was", async () => {
      app = await open({ ...start, settlements: start.settlements?.slice(0, 2) ?? [] })
      await app.saveItem({ ...formOf(rent, "2027-01-05"), amount: 23_000_00 })
      expect(await ahead("2027-01-05")).toEqual([
        ["2026-12-05", 22_000_00],
        ["2027-01-05", 23_000_00],
      ])
    })

    it("keeps that a bill of today has not gone out yet, so time does not settle it", async () => {
      app.clock.today = "2027-01-05"
      await app.settle({ itemId: rent.id, date: "2027-01-05", result: "reopened" })
      const saved = await app.saveItem({ ...formOf(rent, "2027-01-05"), amount: 23_000_00 })
      app.clock.today = "2027-01-06"
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      expect(await ahead("2027-02-05")).toEqual([
        ["2027-01-05", 23_000_00],
        ["2027-02-05", 23_000_00],
      ])
      await app.undo(saved)
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      expect(await ahead("2027-01-05")).toEqual([["2027-01-05", 22_000_00]])
    })

    it("comes on an earlier day too once its payment ahead has not gone out", async () => {
      await notOutYet("2027-01-05")
      const rule = { repeats: "month", every: 1, day: 4 } as const
      await app.saveItem({ ...formOf(rent, "2027-01-04"), rule })
      expect(await ahead("2027-02-04")).toEqual([
        ["2027-01-04", 22_000_00],
        ["2027-02-04", 22_000_00],
      ])
    })

    describe("with a day that is open before one that is settled", () => {
      /** The day that the form opens with. */
      const formDay = async (name: string) => {
        const found = repeatingIn(await app.snapshot()).find(({ item }) => item.name === name)
        if (!found?.changesOn) throw new Error(`nothing to change of ${name}`)
        return found.changesOn
      }
      const settledAhead = ["paid", "skipped"] as const

      it.each(settledAhead)("leaves the open one as it was, after one %s ahead", async (result) => {
        await app.settle({ itemId: rent.id, date: "2027-02-05", result })
        const { raw } = safeToSpend(await app.snapshot())
        const startsOn = await formDay("Rent")
        expect(startsOn).toBe("2027-03-05")
        const saved = await app.saveItem({ ...formOf(rent, startsOn), amount: 23_000_00 })
        expect(await ahead("2027-04-05")).toEqual([
          ["2027-01-05", 22_000_00],
          ["2027-03-05", 23_000_00],
          ["2027-04-05", 23_000_00],
        ])
        expect(safeToSpend(await app.snapshot()).raw).toBe(raw)
        await app.undo(saved)
        expect(await rowsOf("Rent")).toHaveLength(1)
      })

      it("takes another name and category at once", async () => {
        await app.settle({ itemId: rent.id, date: "2027-02-05", result: "skipped" })
        const categoryId = categoryOf("Bills").id
        const form = formOf(rent, await formDay("Rent"))
        await app.saveItem({ ...form, name: "Flat", categoryId })
        expect(await items()).toMatchObject([{ name: "Flat", categoryId, endsOn: null }])
        expect(await ahead("2027-03-05")).toEqual([
          ["2027-01-05", 22_000_00],
          ["2027-03-05", 22_000_00],
        ])
      })

      it("makes room for another main income, and is still waited for", async () => {
        const rule = { repeats: "month", every: 1, day: 28 } as const
        const main = { ...income, rule, startsOn: "2026-12-28", isMainIncome: true } as const
        const salary = itemRow("Salary", main)
        app = await open({ ...start, items: [salary], transactions: [], settlements: [] })
        await app.settle({ itemId: salary.id, date: "2027-01-28", result: "skipped" })
        await app.saveItem(newItem({ ...main, name: "New job", startsOn: "2027-01-10" }))
        expect(await rowsOf("Salary")).toMatchObject([
          { isMainIncome: true, startsOn: "2026-12-28", endsOn: "2027-02-27" },
          { isMainIncome: false, startsOn: "2027-02-28", endsOn: null },
        ])
      })
    })

    it("cannot go back before a date that is settled", async () => {
      const early = settlementRow("Rent", "2027-01-05", { result: "skipped" })
      app = await open({ ...start, settlements: [...(start.settlements ?? []), early] })
      const rule = { repeats: "month", every: 1, day: 2 } as const
      const input = { ...formOf(rent, "2027-01-02"), rule }
      expect(await refusal(app.saveItem(input))).toBe(
        "A later date of it is settled already. Choose a day after that.",
      )
    })

    it("knows a date that is settled, or that waits, also once it had another day between", async () => {
      const onDay = async (day: number, startsOn: DateKey) => {
        const row = (await rowsOf("Rent")).at(-1)
        if (row === undefined) throw new Error("no rent")
        return app.saveItem({
          ...formOf(row, startsOn),
          rule: { repeats: "month", every: 1, day } as const,
        })
      }
      await app.settle({ itemId: rent.id, date: "2027-01-05", result: "skipped" })
      await onDay(10, "2027-01-10")
      for (const [day, startsOn] of [
        [5, "2027-01-05"],
        [2, "2027-01-02"],
      ] as const) {
        expect(await refusal(onDay(day, startsOn))).toBe(
          "A later date of it is settled already. Choose a day after that.",
        )
      }

      app = await open(start)
      await notOutYet("2027-01-05")
      await onDay(10, "2027-01-10")
      await onDay(5, "2027-01-05")
      app.clock.today = "2027-01-06"
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      expect(await ahead("2027-02-05")).toEqual([
        ["2027-01-05", 22_000_00],
        ["2027-02-05", 22_000_00],
      ])
    })

    it("of one that has never happened changes it in its place", async () => {
      const input = newItem()
      await app.saveItem(input)
      const rule = { repeats: "month", every: 1, day: 28 } as const
      const change = { rule, startsOn: "2026-12-28", amount: 700_00 } as const
      await app.saveItem({ ...input, version: 1, ...change })
      expect(await rowsOf("Internet")).toMatchObject([{ id: input.id, ...change }])
    })

    it("cannot make another kind of it, or change the payment of a loan", async () => {
      const income = { entryKind: "in", label: "income", categoryId: categoryOf("Salary").id }
      expect(
        await refusal(app.saveItem({ ...formOf(rent, "2027-01-05"), ...income } as ItemInput)),
      ).toBe("It cannot become something else. End it and add another one.")

      const loan = { entryKind: "move", toAccountId: idOf("Bike loan"), categoryId: null } as const
      app = await open({
        ...start,
        items: [rent, itemRow("Bike loan", { ...loan, label: "loan" })],
      })
      const form = { ...newItem(loan), label: "move", id: idOf("Bike loan"), version: 1 } as const
      const told = "This is the payment of a loan. Change it on the page of the loan."
      expect(await refusal(app.saveItem(form))).toBe(told)
      expect(await refusal(app.endItem({ id: idOf("Bike loan"), version: 1 }))).toBe(told)
    })

    it("made on two devices is made on one, and the other is told", async () => {
      await app.saveItem({ ...formOf(rent, "2027-01-05"), amount: 23_000_00 })
      expect(
        await refusal(app.saveItem({ ...formOf(rent, "2027-01-05"), amount: 24_000_00 })),
      ).toBe("This was changed somewhere else in the meantime.")
      expect(await rowsOf("Rent")).toHaveLength(2)
    })
  })

  describe("the main income", () => {
    const salary = (name: string, day: number): ItemInput => ({
      ...newItem({ name, amount: 80_000_00, categoryId: categoryOf("Salary").id }),
      ...({ entryKind: "in", label: "income", isMainIncome: true } as const),
      rule: { repeats: "month", every: 1, day },
      startsOn: `2027-01-${String(day).padStart(2, "0")}` as ItemInput["startsOn"],
    })

    it("is one item at most", async () => {
      await app.saveItem(salary("Old job", 28))
      expect((await app.snapshot()).mainIncome).toEqual({ payday: "2027-01-28", late: null })
      const saved = await app.saveItem(salary("New job", 10))
      const main = (await items()).filter(({ isMainIncome }) => isMainIncome)
      expect(main.map(({ name }) => name)).toEqual(["New job"])
      expect((await app.snapshot()).mainIncome).toEqual({ payday: "2027-01-10", late: null })

      await app.undo(saved)
      expect((await app.snapshot()).mainIncome).toEqual({ payday: "2027-01-28", late: null })
    })

    it("stays that of the months in which it was", async () => {
      const old = itemRow("Old job", { entryKind: "in", label: "income", isMainIncome: true })
      const paid = entryRow("Salary", { kind: "in", itemId: old.id, date: "2026-12-05" })
      app = await open({
        ...start,
        items: [{ ...old, startsOn: "2026-12-05", categoryId: categoryOf("Salary").id }],
        transactions: [paid],
        settlements: [settlementRow("Old job", "2026-12-05", { transactionId: paid.id })],
      })
      await app.saveItem(salary("New job", 10))
      expect(await rowsOf("Old job")).toMatchObject([
        { isMainIncome: true, endsOn: "2027-01-04" },
        { isMainIncome: false, startsOn: "2027-01-05", endsOn: null },
      ])
    })
  })

  describe("ending one", () => {
    it("leaves what was, and nothing to come", async () => {
      const saved = await app.endItem({ id: rent.id, version: 1 })
      expect(saved).toMatchObject({ deleted: false })
      expect(await rowsOf("Rent")).toMatchObject([{ endsOn: "2027-01-04" }])
      expect(await ahead("2027-06-05")).toEqual([])
      expect(await app.endItem({ id: rent.id, version: 2 })).toEqual({
        changeId: null,
        deleted: false,
      })
      await app.undo(saved)
      expect(await ahead("2027-01-05")).toHaveLength(1)
    })

    it("that was changed on another device is told, as it would go on", async () => {
      await app.saveItem({ ...formOf(rent, "2027-01-05"), amount: 23_000_00 })
      expect(await refusal(app.endItem({ id: rent.id, version: 1 }))).toBe(
        "This was changed somewhere else in the meantime.",
      )
      expect(await ahead("2027-01-05")).toEqual([["2027-01-05", 23_000_00]])
    })

    it("keeps a date that is due already, which can still be charged", async () => {
      app = await open({ ...start, settlements: start.settlements?.slice(0, 2) ?? [] })
      await app.endItem({ id: rent.id, version: 1 })
      expect(await ahead("2027-06-05")).toEqual([["2026-12-05", 22_000_00]])
    })

    it("before its first date removes it", async () => {
      const input = newItem()
      await app.saveItem(input)
      const saved = await app.endItem({ id: input.id, version: 1 })
      expect(saved).toMatchObject({ deleted: true })
      expect(await rowsOf("Internet")).toEqual([])
      await app.undo(saved)
      expect(await rowsOf("Internet")).toHaveLength(1)
    })

    it("before its first date keeps one whose use was counted", async () => {
      const music = itemRow("Music", { label: "subscription", startsOn: "2027-01-05" })
      const week = useRow("Music", "2026-12-21", 3)
      app = await open({
        ...start,
        items: [music],
        transactions: [],
        settlements: [],
        usage: [week],
      })
      expect(await app.endItem({ id: music.id, version: 1 })).toMatchObject({ deleted: false })
      expect(await ahead("2027-06-05")).toEqual([])
    })

    it.each([
      ["on its last day takes no charge", "2026-12-25", []],
      ["after a trial leaves the charge of today", "2026-12-24", [["2026-12-25", 499_00]]],
    ] as const)("of a trial %s", async (_, trialEnds, left) => {
      const films = itemRow("Films", {
        ...{ label: "subscription", amount: 499_00, startsOn: "2026-12-25", trialEnds },
        rule: { repeats: "month", every: 1, day: 25 },
      })
      app = await open({ ...start, items: [films], transactions: [], settlements: [] })
      const saved = await app.endItem({ id: films.id, version: 1 })
      expect(await ahead("2027-06-05")).toEqual(left)
      await app.undo(saved)
      expect(await ahead("2026-12-25")).toEqual([["2026-12-25", 499_00]])
    })

    it("of the half that is to come removes only that half", async () => {
      await app.saveItem({ ...formOf(rent, "2027-01-05"), amount: 23_000_00 })
      const [, after] = await rowsOf("Rent")
      await app.endItem({ id: after?.id ?? "", version: 1 })
      expect(await rowsOf("Rent")).toMatchObject([{ id: rent.id, endsOn: "2027-01-04" }])
      expect(await ahead("2027-06-05")).toEqual([])
    })
  })

  describe("an account that something still uses cannot be closed", () => {
    const uses: [string, string, Partial<StoredItem>][] = [
      ["a bill", "Main bank", {}],
      ["a subscription on a card", "Everyday card", { label: "subscription", accountId: card }],
      ["income", "Main bank", { entryKind: "in", label: "income" }],
      [
        "a transfer from it",
        "Savings",
        { entryKind: "move", label: "move", accountId: idOf("Savings"), toAccountId: idOf("Ravi") },
      ],
      [
        "a transfer to it",
        "Savings",
        { entryKind: "move", label: "move", toAccountId: idOf("Savings") },
      ],
      [
        "something that happens once",
        "Main bank",
        { rule: { repeats: "once" }, startsOn: "2027-01-12" },
      ],
      ["a date that was not settled", "Main bank", { endsOn: "2026-10-30" }],
    ]
    it.each(uses)("%s", async (_kind, name, change) => {
      app = await open({
        ...start,
        items: [itemRow("Something", change)],
        transactions: [],
        settlements: [],
      })
      const { stops } = await app.account(name)
      expect(stops).toContainEqual({ kind: "open-item", name: "Something" })
    })

    it("and can once it is over", async () => {
      const once = { rule: { repeats: "once" }, startsOn: "2026-12-05" } as const
      app = await open({
        ...start,
        items: [itemRow("Something", once)],
        transactions: [],
        settlements: [settlementRow("Something", "2026-12-05", { result: "skipped" })],
      })
      const { stops } = await app.account("Main bank")
      expect(stops.filter(({ kind }) => kind === "open-item")).toEqual([])
    })
  })
})
