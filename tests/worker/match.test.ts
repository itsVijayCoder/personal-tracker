import * as fc from "fast-check"
import { beforeEach, describe, expect, it } from "vitest"
import { type EntryInput, paidOf } from "../../src/modules/money/domain"
import type { SaveItemInput } from "../../src/modules/timeline/domain"
import { addDays, type DateKey } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import { type MoneyApp, openMoney } from "../memory/money-app"
import type { Start } from "../memory/world"
import { moneyWorlds, refusal } from "./money-worlds"

/*
 * ₹3,000 of shoes were bought with the everyday card on 10 December, so its bill of the 20th is
 * ₹3,000, due on 8 January. Rent of ₹2,000 is due on 5 January. The main bank held ₹20,000 on
 * 20 December and pays both. It is 12 January, and the app took both as paid.
 */

const [bank, card] = [idOf("Main bank"), idOf("Everyday card")]
const house = categoryOf("House").id
const food = categoryOf("Food").id
const billed: DateKey = "2026-12-20"
const billDue = "2027-01-08"
const rentDue = "2027-01-05"
const now = "2027-01-12"
const rent = itemRow("Rent", {
  ...{ amount: 2_000_00, categoryId: house, startsOn: rentDue },
  rule: { repeats: "month", every: 1, day: 5 },
})
const start: Start = {
  accountTypes: startTypes,
  accounts: [accountRow("Main bank"), cardRow("Everyday card", { position: 1 })],
  balanceChecks: [
    checkRow("Main bank", 20_000_00),
    checkRow("Everyday card", 0, { date: "2026-12-01" }),
  ],
  categories: startCategories,
  transactions: [entryRow("Shoes", { accountId: card, amount: 3_000_00, date: "2026-12-10" })],
  items: [rent],
}

const expense = (change: Partial<EntryInput> = {}): EntryInput => ({
  ...{ id: newId(), version: 0, kind: "out", accountId: bank, toAccountId: null },
  ...{ amount: 2_000_00, date: now, note: "Rent", categoryId: house },
  ...{ beforeCheck: false, toBeforeCheck: false },
  ...change,
})
const transfer = (change: Partial<EntryInput> = {}): EntryInput =>
  expense({
    ...{ kind: "move", toAccountId: card, amount: 3_000_00, note: "", categoryId: null },
    ...change,
  })

describe.each(moneyWorlds)("an entry that may pay a bill, in %s", (_, open) => {
  let app: MoneyApp
  const openAt = async (day: typeof now | "2027-01-04", change: Start = {}) => {
    app = await open({ ...start, ...change })
    app.clock.today = day
  }
  const held = async () => ({
    bank: (await app.account("Main bank")).balance,
    card: (await app.account("Everyday card")).balance,
  })
  const guesses = async () =>
    (await app.rows("transactions")).filter(({ assumed }) => assumed).length
  const pay = (entry: EntryInput, whole = false) =>
    app.payBill({ cardId: card, statementDate: billed, entry, whole })
  const settle = (entry: EntryInput) =>
    app.settle({ itemId: rent.id, date: rentDue, result: "paid", entry })
  const both = { bank: 15_000_00, card: 0 }

  describe("that was taken as paid", () => {
    beforeEach(async () => {
      await openAt(now)
      await app.assumeBills()
      await app.assumeBills()
      expect(await held()).toEqual(both)
      expect(await guesses()).toBe(2)
    })
    const unasked = async (running: Promise<unknown>) => {
      const rows = await app.rows("transactions")
      expect(await refusal(running)).toMatch(/^This may be .+ Say whether it is\.$/)
      expect(await app.rows("transactions")).toEqual(rows)
    }

    it("is in the facts of a screen, so that the screen can ask", async () => {
      const { assumed } = await app.snapshot()
      expect(assumed.map(({ itemId, date }) => [itemId, date])).toEqual(
        expect.arrayContaining([
          [rent.id, rentDue],
          [null, billDue],
        ]),
      )
      expect(assumed).toHaveLength(2)
    })

    it.each<[string, Partial<EntryInput>]>([
      ["today", {}],
      ["dated back", { date: "2027-01-06" }],
      ["of another amount", { amount: 500_00 }],
      ["from another account", { accountId: idOf("Second bank") }],
    ])(
      "by a transfer to the card is refused until somebody says what it is: %s",
      async (_, one) => {
        await openAt(now, {
          accounts: [...(start.accounts ?? []), accountRow("Second bank", { position: 2 })],
          balanceChecks: [...(start.balanceChecks ?? []), checkRow("Second bank", 9_000_00)],
        })
        await app.assumeBills()
        await app.assumeBills()
        await unasked(app.saveEntry(transfer(one)))
      },
    )

    it("by a transfer to the card counts once", async () => {
      await pay(transfer())
      expect(await held()).toEqual(both)
      expect(await guesses()).toBe(1)
    })

    it("by a transfer dated back counts once", async () => {
      await pay(transfer({ date: "2027-01-06" }))
      expect(await held()).toEqual(both)
    })

    it("by an entry that is changed into a transfer to the card counts once", async () => {
      const typed = expense({ amount: 3_000_00, note: "Card", categoryId: food })
      await app.saveEntry(typed)
      const changed = transfer({ id: typed.id, version: 1 })
      await unasked(app.saveEntry(changed))
      await pay(changed)
      expect(await held()).toEqual(both)
    })

    it("by an entry that paid something else says what becomes of that first", async () => {
      const typed = expense({ amount: 2_000_00, date: "2027-01-05" })
      await settle(typed)
      const changed = transfer({ id: typed.id, version: 1 })
      expect(await refusal(pay(changed))).toBe(
        "It paid Rent. Say whether that has not gone out yet, or is skipped.",
      )
      const saved = await pay({ ...changed, bill: "reopened" })
      expect(await held()).toEqual({ bank: 17_000_00, card: 0 })
      expect(await app.rows("settlements")).toMatchObject([
        { itemId: rent.id, result: "reopened", transactionId: null },
      ])
      await app.undo(saved)
      expect(await held()).toEqual(both)
    })

    it("by a transfer that paid something else, and goes to the card only now, counts once", async () => {
      const saving = itemRow("Saving", {
        ...({ entryKind: "move", label: "move", toAccountId: idOf("Savings") } as const),
        ...{ amount: 3_000_00, startsOn: "2027-01-11", rule: { repeats: "once" } },
      })
      await openAt(now, {
        accounts: [...(start.accounts ?? []), accountRow("Savings", { position: 2 })],
        balanceChecks: [...(start.balanceChecks ?? []), checkRow("Savings", 0)],
        items: [saving],
      })
      await app.assumeBills()
      await app.assumeBills()
      const typed = transfer({ toAccountId: idOf("Savings") })
      await app.settle({ itemId: saving.id, date: "2027-01-11", result: "paid", entry: typed })
      expect(await held()).toEqual({ bank: 14_000_00, card: 0 })

      const changed = { ...typed, version: 1, toAccountId: card }
      const why = "It paid Saving. Say whether that has not gone out yet, or is skipped."
      expect(await refusal(app.saveEntry(changed))).toBe(why)
      await unasked(app.saveEntry({ ...changed, bill: "skipped" }))
      await pay({ ...changed, bill: "skipped" })
      expect(await held()).toEqual({ bank: 17_000_00, card: 0 })
    })

    it("by a transfer that goes to the card only now counts once", async () => {
      await openAt(now, {
        accounts: [...(start.accounts ?? []), accountRow("Second bank", { position: 2 })],
        balanceChecks: [...(start.balanceChecks ?? []), checkRow("Second bank", 0)],
      })
      await app.assumeBills()
      await app.assumeBills()
      const typed = transfer({ toAccountId: idOf("Second bank") })
      await app.saveEntry(typed)
      const changed = { ...typed, version: 1, toAccountId: card }
      await unasked(app.saveEntry(changed))
      await pay(changed)
      expect(await held()).toEqual(both)
    })

    it("stands beside the transfer when somebody says that it is another one", async () => {
      const typed = transfer({ notFor: [card] })
      const saved = await app.saveEntry(typed)
      expect(await held()).toEqual({ bank: 12_000_00, card: 3_000_00 })
      // The same request once more, and a change of its words, are not asked about again.
      expect(await app.saveEntry(typed)).toMatchObject({ changeId: null })
      await app.saveEntry(transfer({ id: typed.id, version: 1, note: "Ahead" }))
      expect(saved.changeId).not.toBeNull()
    })

    const plan: SaveItemInput = {
      ...{ id: newId(), version: 0, entryKind: "move", label: "move", name: "Card" },
      ...{ accountId: bank, toAccountId: card, amount: 3_000_00, categoryId: null },
      ...{ rule: { repeats: "month", every: 1, day: 12 }, startsOn: "2027-02-12" },
      ...{ isMainIncome: false, trialEnds: null, tracksUse: false, cancelUrl: null },
    }

    it("is asked about by a transfer that is to repeat too", async () => {
      const entry = transfer({ id: plan.id })
      await unasked(app.saveItem({ ...plan, entry }))
      expect(await app.rows("items")).toHaveLength(1)
      await app.saveItem({ ...plan, entry: { ...entry, notFor: [card] } })
      expect(await app.rows("items")).toHaveLength(2)
    })

    it("is not paid by a planned transfer too", async () => {
      await app.saveItem({ ...plan, startsOn: now })
      const paid = { itemId: plan.id, date: now, result: "paid" } as const
      const why =
        "The bill of Everyday card was taken as paid already. Say first that it has not gone out yet."
      expect(await refusal(app.settle(paid))).toBe(why)
      expect(await refusal(app.settle({ ...paid, entry: transfer() }))).toBe(why)
      // The bill cannot take what the plan is about either, before somebody says so.
      await unasked(pay(transfer()))

      await app.reopenBill({ cardId: card, statementDate: billed })
      await app.settle(paid)
      expect(await held()).toEqual(both)
    })

    it("leaves a planned transfer to a person, as the job cannot know what it is", async () => {
      await app.saveItem({ ...plan, startsOn: now })
      app.clock.today = "2027-01-13"
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      expect(await held()).toEqual(both)
      expect(await app.rows("settlements")).toContainEqual(
        expect.objectContaining({ itemId: plan.id, date: now, result: "reopened" }),
      )
      // Nor once two newer bills are there, and nobody looks at that one any more.
      app.clock.today = "2027-03-01"
      for (const date of ["2027-01-15", "2027-02-15"] as const) {
        await app.saveEntry(expense({ accountId: card, amount: 700_00, date, categoryId: food }))
      }
      for (let run = 0; run < 5; run += 1) await app.assumeBills()
      const planned = (await app.rows("transactions")).filter(({ itemId }) => itemId === plan.id)
      expect(planned.map(({ date }) => date)).toEqual(["2027-02-12"])
    })

    it("by an expense gives way to it", async () => {
      await unasked(app.saveEntry(expense()))
      await settle(expense({ amount: 2_100_00, date: "2027-01-07" }))
      expect(await held()).toEqual({ ...both, bank: 14_900_00 })
      expect(await guesses()).toBe(1)
    })

    it("is not asked about by an expense that is far too small for it", async () => {
      await app.saveEntry(expense({ amount: 100_00, note: "Rent of a bike" }))
      expect(await held()).toEqual({ ...both, bank: 14_900_00 })
    })
  })

  describe("that is still open", () => {
    beforeEach(async () => {
      await openAt("2027-01-04")
    })
    const today = "2027-01-04"

    it("is settled with the real amount and day, and is no everyday spending", async () => {
      const entry = expense({ amount: 1_900_00, date: today })
      expect(await refusal(app.saveEntry(entry))).toBe("This may be Rent. Say whether it is.")
      await settle(entry)
      expect((await held()).bank).toBe(18_100_00)
      expect(await app.rows("settlements")).toMatchObject([
        { itemId: rent.id, date: rentDue, result: "paid", transactionId: entry.id },
      ])
      expect((await app.snapshot()).everydayToday).toEqual({})
      app.clock.today = now
      await app.assumeBills()
      expect((await app.rows("transactions")).filter(({ itemId }) => itemId)).toHaveLength(1)
    })

    it("stays open when somebody says that the expense is something else", async () => {
      await app.saveEntry(expense({ date: today, notFor: [rent.id] }))
      expect(await app.rows("settlements")).toEqual([])
      expect((await app.snapshot()).everydayToday).toEqual({ [bank]: 2_000_00 })
    })

    it("is lowered by a transfer to its card just as when it is paid as a bill", async () => {
      const entry = transfer({ date: today, amount: 1_000_00 })
      const outcomeOf = async (run: () => Promise<unknown>) => {
        await openAt(today)
        await run()
        const { bills } = await app.snapshot()
        const rows = await app.rows("cardStatements")
        return {
          held: await held(),
          bills: bills.map((bill) => [bill.amount, paidOf(bill), bill.reopened]),
          rows: rows.map(({ statementDate, transactionId }) => [statementDate, transactionId]),
        }
      }
      for (const amount of [1_000_00, 3_000_00]) {
        const paid = await outcomeOf(() => pay({ ...entry, amount }))
        expect(await outcomeOf(() => app.saveEntry({ ...entry, amount }))).toEqual(paid)
        expect(paid.held.card).toBe(amount - 3_000_00)
      }
    })
  })

  describe("in part, or of a bill that is corrected,", () => {
    const [shoes] = start.transactions ?? []
    const corrected = (amount: number) =>
      expense({
        ...{ id: shoes?.id ?? "", version: 1, accountId: card, amount, date: "2026-12-10" },
        ...{ note: "Shoes", categoryId: food },
      })
    const took = async () =>
      (await app.rows("transactions")).filter(({ assumed }) => assumed).map(({ amount }) => amount)
    beforeEach(async () => {
      await openAt(now, { items: [] })
    })

    it("lowers what was assumed with it, and Undo brings it back", async () => {
      await app.assumeBills()
      const saved = await app.saveEntry(corrected(2_500_00))
      expect(await held()).toEqual({ bank: 17_500_00, card: 0 })
      expect(saved.balances).toEqual(
        expect.arrayContaining([
          { accountId: bank, balance: 17_500_00 },
          { accountId: card, balance: 0 },
        ]),
      )
      expect(await took()).toEqual([2_500_00])
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      await app.undo(saved)
      expect(await held()).toEqual({ bank: 17_000_00, card: 0 })
    })

    const refund = (date: DateKey) =>
      expense({ kind: "back", accountId: card, amount: 1_000_00, date, note: "", categoryId: food })

    it("goes down with a refund from before it was due, whenever that is typed", async () => {
      await app.saveEntry(refund("2027-01-03"))
      await app.assumeBills()
      const early = await held()
      expect(early).toEqual({ bank: 18_000_00, card: 0 })

      await openAt(now, { items: [] })
      await app.assumeBills()
      const saved = await app.saveEntry(refund("2027-01-03"))
      expect(await held()).toEqual(early)
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      await app.undo(saved)
      expect(await held()).toEqual({ bank: 17_000_00, card: 0 })
    })

    const later = (change: Partial<EntryInput>) =>
      expense({ accountId: card, amount: 700_00, date: "2027-01-10", note: "", ...change })

    it("goes down with it by all of it, whatever was paid for something else since", async () => {
      await app.assumeBills()
      await app.saveEntry(later({}))
      const other = transfer({ amount: 700_00, date: now })
      await app.saveEntry({ ...other, notFor: [card] })
      await app.saveEntry(refund("2027-01-03"))
      expect(await took()).toEqual([2_000_00])
      expect(await held()).toEqual({ bank: 17_300_00, card: 0 })
      // That payment was never for this bill, so more of it changes nothing here.
      await app.saveEntry({ ...other, version: 1, amount: 900_00 })
      expect(await took()).toEqual([2_000_00])
    })

    it.each(["before", "after"])(
      "stays settled when something is bought %s such a refund is typed",
      async (when) => {
        await app.assumeBills()
        if (when === "before") await app.saveEntry(later({}))
        await app.saveEntry(refund("2027-01-03"))
        if (when === "after") await app.saveEntry(later({}))
        expect(await app.assumeBills()).toEqual({ settled: 0 })
        expect(await held()).toEqual({ bank: 18_000_00, card: -700_00 })
        const first = async () => (await app.rows("cardStatements"))[0]
        expect((await first())?.reopened ?? false).toBe(false)
        // What was bought is on the next bill, and that one is taken as paid in its turn.
        app.clock.today = "2027-01-21"
        await app.makeStatements()
        app.clock.today = "2027-02-09"
        expect(await app.assumeBills()).toEqual({ settled: 1 })
        expect(await held()).toEqual({ bank: 17_300_00, card: 0 })
      },
    )

    describe("once the statement after it is confirmed as well", () => {
      const january: DateKey = "2027-01-20"
      const confirm = async (amount: number) => {
        app.clock.today = "2027-01-21"
        await app.makeStatements()
        const about = { accountId: card, statementDate: january, amount }
        await app.confirmStatement({ ...about, nextBill: [] })
      }

      it("goes down with such a refund still", async () => {
        await app.assumeBills()
        await app.saveEntry(later({ amount: 1_700_00 }))
        await app.saveEntry({ ...transfer({ amount: 1_000_00, date: now }), notFor: [card] })
        await confirm(700_00)
        await app.saveEntry(refund("2027-01-03"))
        expect(await took()).toEqual([2_000_00])
        app.clock.today = "2027-02-09"
        expect(await app.assumeBills()).toEqual({ settled: 1 })
        expect(await held()).toEqual({ bank: 16_300_00, card: 0 })
      })

      it.each(["the app", "a person"])(
        "stays settled when %s paid what the refund had left of it",
        async (who) => {
          await app.saveEntry(refund("2027-01-03"))
          if (who === "a person") {
            await pay(transfer({ amount: 2_000_00, date: "2027-01-05" }))
          }
          await app.assumeBills()
          await app.saveEntry(later({}))
          await confirm(700_00)
          app.clock.today = "2027-02-09"
          expect(await app.assumeBills()).toEqual({ settled: 1 })
          expect(await held()).toEqual({ bank: 17_300_00, card: 0 })
        },
      )
    })

    it.each<[string, DateKey, DateKey, number]>([
      ["the part", "2027-01-02", "2027-01-09", 1_500_00],
      ["the part, which came late,", "2027-01-11", "2027-01-11", 1_500_00],
      ["something else", "2027-01-02", "2027-01-02", 2_000_00],
    ])("follows a correction of what was paid: %s", async (which, first, then, left) => {
      const part = transfer({ amount: 1_000_00, date: first })
      await pay(part)
      app.clock.now += 1
      await app.assumeBills()
      expect(await took()).toEqual([2_000_00])
      app.clock.now += 1
      await app.saveEntry(later({}))
      const other = transfer({ amount: 700_00, date: "2027-01-10" })
      await app.saveEntry({ ...other, notFor: [card] })
      const changed = which === "something else" ? { ...other, amount: 900_00 } : part
      await app.saveEntry({
        ...changed,
        ...(changed.id === part.id && { amount: 1_500_00, date: then }),
        ...{ version: 1, notFor: [card] },
      })
      expect(await took()).toEqual([left])
    })

    /** Pays the card for something else, once the bill was taken as paid. */
    const other = (amount: number, change: Partial<EntryInput> = {}) => ({
      ...transfer({ amount, date: "2027-01-10", ...change }),
      notFor: [card],
    })

    it("follows a part that came late, whatever was paid beside it", async () => {
      const parts = [600_00, 400_00].map((amount) => transfer({ amount, date: "2027-01-02" }))
      for (const part of parts) await pay(part)
      app.clock.now += 1
      await app.assumeBills()
      app.clock.now += 1
      await app.saveEntry(later({}))
      await app.saveEntry(other(700_00))
      const [first, second] = parts
      if (first === undefined || second === undefined) throw new Error("two parts")
      app.clock.now += 1
      await app.saveEntry({ ...first, version: 1, date: "2027-01-11" })
      await app.saveEntry({ ...second, version: 1, date: "2027-01-12" })
      expect(await took()).toEqual([2_000_00])
      await app.saveEntry({ ...second, version: 2, date: "2027-01-12", amount: 500_00 })
      expect(await took()).toEqual([1_900_00])
      expect(await held()).toEqual({ bank: 16_300_00, card: 0 })
    })

    it("counts a refund from after the due day that was there before it", async () => {
      const back = refund("2027-01-09")
      await app.saveEntry({ ...back, amount: 500_00 })
      await app.assumeBills()
      expect(await took()).toEqual([2_500_00])
      await app.saveEntry(later({ amount: 900_00 }))
      // What is bought now is on the next bill, though the card owes more again.
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      const beside = other(700_00)
      await app.saveEntry(beside)
      await app.saveEntry({ ...beside, version: 1, amount: 900_00 })
      expect(await took()).toEqual([2_500_00])
      expect(await held()).toEqual({ bank: 16_600_00, card: 0 })
      await app.saveEntry(corrected(2_700_00))
      expect(await took()).toEqual([2_200_00])
      await app.saveEntry({ ...back, version: 1, amount: 600_00 })
      expect(await took()).toEqual([2_100_00])
    })

    it("is no more than what a check before the due day left of it", async () => {
      const checked = { date: "2027-01-05", checkedAt: 1 } as const
      const [bankCheck, cardCheck] = start.balanceChecks ?? []
      if (bankCheck === undefined || cardCheck === undefined) throw new Error("two checks")
      await openAt(now, {
        items: [],
        // The refund of the 3rd was seen in it.
        balanceChecks: [
          ...[bankCheck, cardCheck],
          checkRow("Everyday card", -2_000_00, { id: newId(), ...checked }),
        ],
      })
      await app.saveEntry(later({ amount: 500_00, date: "2027-01-06" }))
      await app.assumeBills()
      expect(await took()).toEqual([2_000_00])
      await app.saveEntry(later({}))
      const beside = other(700_00)
      await app.saveEntry(beside)
      await app.saveEntry({ ...beside, version: 1, amount: 900_00 })
      expect(await took()).toEqual([2_000_00])
      expect(await held()).toEqual({ bank: 17_100_00, card: -300_00 })
      await app.saveEntry({ ...refund("2027-01-07"), amount: 400_00 })
      expect(await took()).toEqual([2_000_00])
    })

    it("leaves what moves to the bill after it to time, as nobody paid less", async () => {
      const seen = { id: newId(), date: "2026-12-22", checkedAt: 1 } as const
      await openAt(now, {
        items: [],
        balanceChecks: [...(start.balanceChecks ?? []), checkRow("Everyday card", -3_000_00, seen)],
      })
      await app.saveEntry(later({ amount: 1_000_00, date: "2026-12-21" }))
      await app.assumeBills()
      app.clock.today = "2027-02-12"
      await app.makeStatements()
      await app.saveEntry(refund("2026-12-11"))
      expect(await took()).toEqual([2_000_00])
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect(await held()).toEqual({ bank: 17_000_00, card: 0 })
    })

    it("stays when more is paid for something else, also once the bill went up", async () => {
      await app.assumeBills()
      await app.saveEntry(later({}))
      const beside = other(700_00)
      await app.saveEntry(beside)
      await app.saveEntry(corrected(3_200_00))
      await app.saveEntry({ ...beside, version: 1, amount: 900_00 })
      expect(await took()).toEqual([3_000_00])
      expect(await held()).toEqual({ bank: 16_100_00, card: 0 })
    })

    it("has the rest assumed of a bill that went up, whatever was paid beside it", async () => {
      await app.assumeBills()
      await app.saveEntry(later({ amount: 900_00 }))
      await app.saveEntry(other(700_00))
      await app.saveEntry(corrected(3_200_00))
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect((await took()).toSorted((a, b) => a - b)).toEqual([200_00, 3_000_00])
      expect(await held()).toEqual({ bank: 16_100_00, card: -200_00 })
    })

    it("tells two payments of the same amount apart", async () => {
      const part = transfer({ amount: 1_000_00, date: "2027-01-02" })
      await pay(part)
      app.clock.now += 1
      await app.assumeBills()
      app.clock.now += 1
      const beside = other(1_000_00)
      await app.saveEntry(beside)
      await app.saveEntry({ ...part, version: 1, date: "2027-01-11" })
      await app.saveEntry({ ...beside, version: 1, amount: 1_200_00 })
      expect(await took()).toEqual([2_000_00])
      await app.saveEntry({ ...part, version: 2, date: "2027-01-11", amount: 1_300_00 })
      expect(await took()).toEqual([1_700_00])
    })

    it("gives way to a payment that is said to be for it only later", async () => {
      await app.assumeBills()
      const paid = other(3_000_00)
      await app.saveEntry(paid)
      expect(await held()).toEqual({ bank: 14_000_00, card: 3_000_00 })
      const saved = await pay(transfer({ id: paid.id, version: 1, date: paid.date }))
      expect(await took()).toEqual([])
      expect(await held()).toEqual({ bank: 17_000_00, card: 0 })
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      await app.undo(saved)
      expect(await held()).toEqual({ bank: 14_000_00, card: 3_000_00 })
    })

    it("is not touched by a planned transfer for the bill after it", async () => {
      const plan = itemRow("Card", {
        ...({ entryKind: "move", label: "move", toAccountId: card } as const),
        ...{ amount: 700_00, startsOn: "2027-02-05", rule: { repeats: "once" } },
      })
      await openAt(now, { items: [plan] })
      await app.assumeBills()
      await app.saveEntry(later({}))
      app.clock.today = "2027-01-21"
      await app.makeStatements()
      app.clock.today = "2027-02-05"
      const entry = transfer({ amount: 700_00, date: "2027-02-05" })
      await app.settle({ itemId: plan.id, date: "2027-02-05", result: "paid", entry })
      await app.saveEntry({ ...entry, version: 1, amount: 900_00 })
      expect(await took()).toEqual([3_000_00])
      expect(await held()).toEqual({ bank: 16_100_00, card: 200_00 })
    })

    it("lets a payment lower an older bill that nobody has paid", async () => {
      await app.assumeBills()
      await app.saveEntry(later({}))
      app.clock.today = "2027-02-12"
      await app.makeStatements()
      await app.assumeBills()
      expect(await took()).toEqual([3_000_00, 700_00])
      await app.reopenBill({ cardId: card, statementDate: billed })
      await app.saveEntry(other(1_000_00, { date: "2027-02-11" }))
      const { bills } = await app.snapshot()
      expect(bills.map((bill) => [bill.statementDate, paidOf(bill)])).toContainEqual([
        billed,
        1_000_00,
      ])
      expect(await held()).toEqual({ bank: 18_300_00, card: -2_000_00 })
    })

    it("is not touched by what pays the bill after it", async () => {
      await app.assumeBills()
      await app.saveEntry(later({}))
      app.clock.today = "2027-01-21"
      await app.makeStatements()
      app.clock.today = "2027-02-05"
      const january = { cardId: card, statementDate: "2027-01-20" } as const
      const paid = transfer({ amount: 700_00, date: "2027-02-05" })
      await app.payBill({ ...january, entry: paid, whole: true })
      await app.saveEntry({ ...paid, version: 1, amount: 900_00 })
      expect(await took()).toEqual([3_000_00])
      // The same when the app took that one as paid too, and a person says what it really was.
      await app.removeEntry({ id: paid.id, version: 2 })
      await openAt(now, { items: [] })
      await app.assumeBills()
      await app.saveEntry(later({}))
      app.clock.today = "2027-02-09"
      await app.assumeBills()
      expect(await took()).toEqual([3_000_00, 700_00])
      const guess = (await app.rows("transactions")).find(({ amount, assumed }) => {
        return assumed && amount === 700_00
      })
      const about = transfer({ id: guess?.id ?? "", version: guess?.version ?? 0 })
      await app.saveEntry({ ...about, amount: 900_00, date: "2027-02-08" })
      expect(await took()).toEqual([3_000_00])
      expect(await held()).toEqual({ bank: 16_100_00, card: 200_00 })
    })

    it("goes down with it by what was more than the card owed that day", async () => {
      await app.saveEntry(
        expense({ accountId: card, amount: 400_00, date: "2027-01-04", note: "" }),
      )
      await app.saveEntry(
        expense({ accountId: card, amount: 700_00, date: "2027-01-10", note: "" }),
      )
      await app.assumeBills()
      await app.saveEntry(refund("2027-01-03"))
      expect(await took()).toEqual([2_400_00])
      const about = { accountId: card, statementDate: billed, nextBill: [] }
      await app.confirmStatement({ ...about, amount: 2_900_00 })
      expect(await took()).toEqual([2_300_00])
    })

    it("stays after a refund from later on, which the card holds then", async () => {
      await app.assumeBills()
      await app.saveEntry(refund("2027-01-10"))
      expect(await held()).toEqual({ bank: 17_000_00, card: 1_000_00 })
    })

    it("goes down once when the bill after it was taken as paid too", async () => {
      await app.saveEntry(
        expense({ accountId: card, amount: 700_00, date: "2027-01-10", note: "" }),
      )
      await app.assumeBills()
      app.clock.today = "2027-02-12"
      await app.assumeBills()
      expect(await took()).toEqual([3_000_00, 700_00])
      await app.saveEntry(corrected(2_500_00))
      expect(await took()).toEqual([2_500_00, 700_00])
      expect(await held()).toEqual({ bank: 16_800_00, card: 0 })
    })

    it("takes it away when nothing is left on the bill", async () => {
      await app.assumeBills()
      await app.removeEntry({ id: shoes?.id ?? "", version: 1 })
      expect(await held()).toEqual({ bank: 20_000_00, card: 0 })
      expect(await took()).toEqual([])
      expect(await app.assumeBills()).toEqual({ settled: 0 })
    })

    it("has only the rest assumed when the bill turns out higher", async () => {
      await app.assumeBills()
      await app.saveEntry(corrected(3_500_00))
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect(await held()).toEqual({ bank: 16_500_00, card: 0 })
      // Lower again, and both together go down with it.
      await app.saveEntry({ ...corrected(2_800_00), version: 2 })
      expect(await held()).toEqual({ bank: 17_200_00, card: 0 })
      expect((await took()).reduce((sum, amount) => sum + amount, 0)).toBe(2_800_00)
    })

    it.each([
      [1_500_00, [1_500_00]],
      [3_000_00, []],
      [1_000_00, [2_000_00]],
    ])("goes on as the rest when the part becomes %i", async (amount, left) => {
      const part = transfer({ amount: 1_000_00, date: "2027-01-02" })
      await app.saveEntry(part)
      await app.assumeBills()
      expect(await took()).toEqual([2_000_00])
      await app.saveEntry({ ...part, version: 1, amount, note: "Early" })
      expect(await took()).toEqual(left)
      expect(await held()).toEqual({ bank: 17_000_00, card: 0 })
    })

    it("follows the real statement too", async () => {
      await app.assumeBills()
      const about = { accountId: card, statementDate: billed, nextBill: [] }
      const saved = await app.confirmStatement({ ...about, amount: 2_600_00 })
      expect(await held()).toEqual({ bank: 17_400_00, card: 0 })
      expect(saved.balances).toEqual(
        expect.arrayContaining([
          { accountId: bank, balance: 17_400_00 },
          { accountId: card, balance: 0 },
        ]),
      )
      await app.undo(saved)
      expect(await held()).toEqual({ bank: 17_000_00, card: 0 })
      await app.confirmStatement({ ...about, amount: 0 })
      expect(await held()).toEqual({ bank: 20_000_00, card: 0 })
      expect(await took()).toEqual([])
    })

    it("does not follow what a real statement has settled already", async () => {
      await app.confirmStatement({
        ...{ accountId: card, statementDate: billed, nextBill: [], amount: 3_000_00 },
      })
      await app.assumeBills()
      await app.saveEntry(corrected(2_500_00))
      expect(await took()).toEqual([3_000_00])
    })
  })
})

/* What is typed late does what it would have done at once, whatever happened in between. */

const rupees = (most: number) => fc.integer({ min: 1, max: most }).map((amount) => amount * 100)
/** A payment that turns out higher. After one that turns out lower, a bill waits for a person. */
const paidUp = (most: number) =>
  fc
    .tuple(rupees(most), fc.oneof(fc.constant(0), rupees(most)))
    .map(([first, more]) => ({ first, last: first + more, pays: true }))
const boughtSince = fc.record({
  ...{ first: rupees(2_000), last: rupees(2_000) },
  pays: fc.constant(false),
})
const since = fc.record({ what: fc.oneof(paidUp(1_500), boughtSince), day: fc.nat(3) })
/** Something on the card, so many days after 11 December. */
const onCard = fc.record({ day: fc.nat(28), amount: rupees(2_000) })
const month = fc.record({
  bought: fc.array(onCard, { maxLength: 2 }),
  refunds: fc.array(onCard, { maxLength: 2 }),
  /** What a person paid of the bill before it was due, and what is known of it later. */
  parts: fc.array(fc.tuple(paidUp(1_500), fc.nat(4)), { maxLength: 2 }),
  /** What came back after the due day, and was typed before the app took the rest as paid. */
  lateRefund: fc.option(fc.tuple(paidUp(800), fc.integer({ min: 1, max: 4 })), { nil: null }),
  /** The card was looked at so many days after its statement, and said what it really owed. */
  checkedOn: fc.option(fc.integer({ min: 1, max: 18 }), { nil: null }),
  /** After the due day: bought with the card, or paid to it for something else. */
  since: fc.array(since, { maxLength: 3 }),
  statement: fc.constantFrom("none", "made", "confirmed"),
})
/** When the refunds and the corrections are typed. */
const times = ["before it is taken as paid", "right after that", "at the end"] as const

it.each([1, 2])("a correction does the same whenever it is typed, part %i", async () => {
  await fc.assert(
    fc.property(
      month,
      async ({ bought, refunds, parts, lateRefund, checkedOn, since, statement }) => {
        /** What the card says on a day. What is typed with that day comes after it. */
        const realCheck = (date: DateKey) => {
          const until = (all: typeof bought) =>
            all.reduce(
              (sum, { day, amount }) => sum + (addDays("2026-12-11", day) < date ? amount : 0),
              0,
            )
          const paid = parts.reduce(
            (sum, [{ last }, late]) => sum + (late === 0 && date > "2027-01-02" ? last : 0),
            0,
          )
          const amount = paid + until(refunds) - until(bought) - 3_000_00
          return checkRow("Everyday card", amount, { id: newId(), date, checkedAt: 1 })
        }
        /** What the statement of January says, the same each time. */
        let read: number | null = null
        const outcomeOf = async (time: (typeof times)[number]) => {
          const checks = checkedOn === null ? [] : [realCheck(addDays(billed, checkedOn))]
          const balanceChecks = [...(start.balanceChecks ?? []), ...checks]
          const app = await openMoney({ ...start, items: [], balanceChecks })
          app.clock.today = now
          const known = new Map<string, EntryInput>()
          const save = async (name: string, entry: EntryInput) => {
            app.clock.now += 1
            const { id, version } = known.get(name) ?? { id: entry.id, version: -1 }
            const input = { ...entry, id, version: version + 1, notFor: [card] }
            const { changeId } = await app.saveEntry(input)
            if (changeId !== null) known.set(name, input)
          }
          const job = async () => {
            app.clock.now += 1
            await app.assumeBills()
          }
          const saveCards = async (kind: "out" | "back", all: typeof bought) => {
            for (const [index, { day, amount }] of all.entries()) {
              const date = addDays("2026-12-11", day)
              const entry = expense({ kind, accountId: card, amount, date, note: "" })
              await save(`${kind} ${String(index)}`, entry)
            }
          }
          const saveSince = async (which: "first" | "last") => {
            for (const [index, { what, day }] of since.entries()) {
              const { pays, [which]: amount } = what
              const about = { amount, date: addDays("2027-01-09", day), note: "" }
              const entry = pays ? transfer(about) : expense({ ...about, accountId: card })
              await save(`since ${String(index)}`, entry)
              await job()
            }
          }
          const saveEarly = async (which: "first" | "last") => {
            for (const [index, [{ [which]: amount }, late]] of parts.entries()) {
              const isMoved = which === "last" && late > 0
              const date = isMoved ? addDays(billDue, late) : "2027-01-02"
              await save(`part ${String(index)}`, transfer({ amount, date }))
            }
            if (lateRefund === null) return
            const [{ [which]: amount }, day] = lateRefund
            const about = { amount, date: addDays(billDue, day), note: "" }
            await save("late refund", expense({ ...about, kind: "back", accountId: card }))
          }

          await saveCards("out", bought)
          await saveEarly("first")
          if (time === "before it is taken as paid") {
            await saveCards("back", refunds)
            await saveEarly("last")
          }
          await job()
          if (time === "right after that") await saveCards("back", refunds)
          if (time === "right after that") await saveEarly("last")
          await saveSince(time === "at the end" ? "first" : "last")
          if (statement !== "none") {
            app.clock.today = "2027-01-21"
            await app.makeStatements()
            if (statement === "confirmed") {
              read ??= 0 - (await app.account("Everyday card")).balance
              const about = { accountId: card, statementDate: "2027-01-20", amount: read } as const
              await app.confirmStatement({ ...about, nextBill: [] })
            }
            app.clock.today = "2027-02-12"
            await job()
          }
          if (time === "at the end") {
            await saveCards("back", refunds)
            await saveEarly("last")
            await saveSince("last")
          }
          await job()
          await job()
          return {
            bank: (await app.account("Main bank")).balance,
            card: (await app.account("Everyday card")).balance,
          }
        }
        const [first, ...others] = times
        const onTime = await outcomeOf(first)
        for (const time of others) expect(await outcomeOf(time), time).toEqual(onTime)
      },
    ),
    { numRuns: 40 },
  )
})
