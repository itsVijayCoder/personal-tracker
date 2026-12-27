import { beforeEach, describe, expect, it } from "vitest"
import { cardBills, type EntryInput, openBill } from "../../src/modules/money/domain"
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
  typeOf,
} from "../fixtures/lists"
import type { MoneyApp } from "../memory/money-app"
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
  const openAt = async (day: DateKey, change: Start = {}) => {
    app = await open({ ...start, ...change })
    app.clock.today = day
  }
  const held = async () => ({
    bank: (await app.account("Main bank")).balance,
    card: (await app.account("Everyday card")).balance,
  })
  const guesses = async () =>
    (await app.rows("transactions")).filter(({ assumed }) => assumed).length
  /** Says of a transfer that it is the bill of December. */
  const pay = (entry: EntryInput) => app.saveEntry({ ...entry, paysBill: billed })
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
      const typed = transfer({ paysBill: null })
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
      await app.saveItem({ ...plan, entry: { ...entry, paysBill: null } })
      expect(await app.rows("items")).toHaveLength(2)
    })

    it("is not paid by a planned transfer too", async () => {
      await app.saveItem({ ...plan, startsOn: now })
      const paid = { itemId: plan.id, date: now, result: "paid" } as const
      const why =
        "The bill of Everyday card was taken as paid already. Say first that it has not gone out yet."
      expect(await refusal(app.settle(paid))).toBe(why)
      await unasked(app.settle({ ...paid, entry: transfer() }))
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
      // Nor once two newer bills are there. The next date comes after the due day of its bill too.
      app.clock.today = "2027-03-01"
      for (const date of ["2027-01-15", "2027-02-15"] as const) {
        await app.saveEntry(expense({ accountId: card, amount: 700_00, date, categoryId: food }))
      }
      for (let run = 0; run < 5; run += 1) await app.assumeBills()
      const planned = (await app.rows("transactions")).filter(({ itemId }) => itemId === plan.id)
      expect(planned).toEqual([])
      expect(await app.rows("settlements")).toContainEqual(
        expect.objectContaining({ itemId: plan.id, date: "2027-02-12", result: "reopened" }),
      )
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
      const entry = transfer({ date: today })
      const outcomeOf = async (run: () => Promise<unknown>) => {
        await openAt(today)
        await run()
        const { cards } = await app.snapshot()
        return { held: await held(), bills: cards.map((facts) => cardBills(facts, today)) }
      }
      const paid = await outcomeOf(() =>
        app.payBill({ cardId: card, statementDate: billed, entry }),
      )
      expect(paid.bills).toMatchObject([[{ paid: 3_000_00, left: 0 }]])
      // Nobody has to say what it is, as nothing was taken as paid yet.
      expect(await outcomeOf(() => app.saveEntry(entry))).toEqual(paid)
      expect(await outcomeOf(() => pay(entry))).toEqual(paid)
    })
  })

  describe("of a card, and what the app assumed for it", () => {
    const shoes = idOf("Shoes")
    const corrected = (amount: number) =>
      expense({
        ...{ id: shoes, version: 1, accountId: card, amount, date: "2026-12-10" },
        ...{ note: "Shoes", categoryId: food },
      })
    const bought = (amount: number, date: DateKey) =>
      expense({ accountId: card, amount, date, note: "", categoryId: food })
    const guess = async () => {
      const found = (await app.rows("transactions")).filter(({ assumed }) => assumed)
      expect(found).toHaveLength(1)
      const [row] = found
      if (row === undefined) throw new Error("nothing is assumed")
      return row
    }
    const took = async () =>
      (await app.rows("transactions")).filter(({ assumed }) => assumed).map(({ amount }) => amount)
    const left = async () => {
      const { cards, today } = await app.snapshot()
      return cards.flatMap((facts) => openBill(cardBills(facts, today))?.left ?? 0)
    }
    /** The guess as a form shows it, with a change. */
    const touched = async (change: Partial<EntryInput>): Promise<EntryInput> => {
      const { id, version, accountId, toAccountId, amount, date } = await guess()
      return transfer({ id, version, accountId, toAccountId, amount, date, ...change })
    }
    const others: Start = {
      accounts: [
        ...(start.accounts ?? []),
        accountRow("Second bank", { position: 2 }),
        cardRow("Other card", { position: 3 }),
      ],
      balanceChecks: [
        ...(start.balanceChecks ?? []),
        checkRow("Second bank", 9_000_00),
        checkRow("Other card", 0),
      ],
    }
    beforeEach(async () => {
      await openAt(now, { items: [], ...others })
      expect(await app.assumeBills()).toEqual({ settled: 1 })
    })

    it("follows a correction in the same commit, and Undo brings both back", async () => {
      const saved = await app.saveEntry(corrected(2_500_00))
      expect(saved.balances).toEqual(
        expect.arrayContaining([
          { accountId: bank, balance: 17_500_00 },
          { accountId: card, balance: 0 },
        ]),
      )
      expect(await took()).toEqual([2_500_00])
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      await app.undo(saved)
      expect(await took()).toEqual([3_000_00])
      expect(await held()).toEqual({ bank: 17_000_00, card: 0 })
    })

    it("goes with the last of what was on the bill, and comes back with it", async () => {
      const saved = await app.removeEntry({ id: shoes, version: 1 })
      expect(await took()).toEqual([])
      expect(await held()).toEqual({ bank: 20_000_00, card: 0 })
      await app.undo(saved)
      expect(await guess()).toMatchObject({ amount: 3_000_00, date: billDue, accountId: bank })
    })

    it("lets Undo take back a change although something else moved it since", async () => {
      const first = await app.saveEntry(corrected(2_500_00))
      await app.saveEntry(bought(400_00, "2026-12-11"))
      expect(await took()).toEqual([2_900_00])
      await app.undo(first)
      expect(await took()).toEqual([3_400_00])
      expect(await held()).toEqual({ bank: 16_600_00, card: 0 })
    })

    it("says that it had not gone out when a person deletes it, until Undo", async () => {
      const { id, version } = await guess()
      const saved = await app.removeEntry({ id, version })
      expect(await took()).toEqual([])
      expect(await left()).toEqual([3_000_00, 0])
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      await app.saveEntry(corrected(2_000_00))
      expect(await took()).toEqual([])
      await app.undo(saved)
      expect(await took()).toEqual([2_000_00])
      expect(await held()).toEqual({ bank: 18_000_00, card: 0 })
    })

    it.each<[string, Partial<EntryInput>, object]>([
      ["marked as something else", { paysBill: null }, { bank: 17_000_00, card: 0 }],
      [
        "sent to another account",
        { toAccountId: idOf("Second bank") },
        { bank: 17_000_00, card: -3_000_00 },
      ],
      [
        "sent to another card",
        { toAccountId: idOf("Other card") },
        { bank: 17_000_00, card: -3_000_00 },
      ],
      [
        "made an expense",
        { kind: "out", toAccountId: null, categoryId: food },
        { bank: 17_000_00, card: -3_000_00 },
      ],
      ["moved to before the bill", { date: "2026-12-20" }, { bank: 17_000_00, card: 0 }],
    ])("says the same when it is %s", async (_, change, holds) => {
      await app.saveEntry(await touched(change))
      expect(await took()).toEqual([])
      expect(await held()).toEqual(holds)
      expect(await app.rows("cardStatements")).toMatchObject([
        { statementDate: billed, reopened: true },
      ])
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      expect(await took()).toEqual([])
    })

    it.each<[string, Partial<EntryInput>, object, number]>([
      ["less", { amount: 1_000_00 }, { bank: 19_000_00, card: -2_000_00 }, 2_000_00],
      ["on another day", { date: "2027-01-06" }, { bank: 17_000_00, card: 0 }, 0],
      ["another account", { accountId: idOf("Second bank") }, { bank: 20_000_00, card: 0 }, 0],
      ["other words", { note: "Seen in the bank" }, { bank: 17_000_00, card: 0 }, 0],
    ])("is a real payment once a person says %s", async (_, change, holds, rest) => {
      const saved = await app.saveEntry(await touched(change))
      expect(await took()).toEqual([])
      expect(await held()).toEqual(holds)
      expect(await left()).toEqual([rest, 0])
      const rows = await app.rows("cardStatements")
      expect(rows.filter(({ reopened }) => reopened)).toEqual([])
      await app.undo(saved)
      expect(await took()).toEqual([3_000_00])
    })

    it("comes back when a real payment is deleted, as if that had never been typed", async () => {
      const paid = transfer({ amount: 1_000_00 })
      await pay(paid)
      expect(await took()).toEqual([])
      expect(await left()).toEqual([2_000_00, 0])
      const saved = await app.removeEntry({ id: paid.id, version: 1 })
      expect(await held()).toEqual({ bank: 17_000_00, card: 0 })
      expect(await took()).toEqual([3_000_00])
      await app.undo(saved)
      expect(await took()).toEqual([])
    })

    it("follows the real statement, and goes with a statement of nothing", async () => {
      const about = { accountId: card, statementDate: billed, nextBill: [] }
      const saved = await app.confirmStatement({ ...about, amount: 2_600_00 })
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

    describe("once the next bill is out", () => {
      const january: DateKey = "2027-01-20"
      beforeEach(async () => {
        await app.saveEntry(bought(700_00, "2027-01-10"))
        app.clock.today = "2027-01-22"
        await app.makeStatements()
      })

      it("asks first about the older one, whatever the amount is", async () => {
        const late = transfer({ amount: 700_00, date: "2027-01-22" })
        expect(await refusal(app.saveEntry(late))).toBe(
          "This may be the bill of Everyday card. Say whether it is.",
        )
        await app.saveEntry({ ...late, paysBill: january })
        expect(await took()).toEqual([3_000_00])
        expect(await held()).toEqual({ bank: 16_300_00, card: 0 })
      })

      it("had not gone out by then when a later payment was for it", async () => {
        const late = transfer({ date: "2027-01-22", paysBill: billed })
        const saved = await app.saveEntry(late)
        expect(await took()).toEqual([])
        // What it lacked is on the newer one, and this pays that.
        expect(await left()).toEqual([700_00, 0])
        expect(await held()).toEqual({ bank: 17_000_00, card: -700_00 })
        await app.undo(saved)
        expect(await took()).toEqual([3_000_00])
        expect(await left()).toEqual([700_00, 0])
      })

      it("refuses a payment of a day for a bill that came only after it", async () => {
        const early = transfer({ date: "2027-01-15", paysBill: january })
        expect(await refusal(app.saveEntry(early))).toBe(
          "The bill counts what was paid up to its last day. Choose a later day.",
        )
      })

      it("keeps the answer in the time of its bill, and asks again elsewhere", async () => {
        const other = transfer({ amount: 500_00, date: "2027-01-12", paysBill: null })
        await app.saveEntry(other)
        await app.saveEntry({
          ...other,
          paysBill: undefined,
          version: 1,
          amount: 600_00,
          date: "2027-01-19",
        })
        const stored = async () =>
          (await app.rows("transactions")).find(({ id }) => id === other.id)?.notForBill
        expect(await stored()).toBe(true)
        const moved = { ...other, paysBill: undefined, version: 2, date: "2027-01-22" } as const
        expect(await refusal(app.saveEntry(moved))).toMatch(/^This may be the bill/)
        await app.saveEntry({ ...moved, paysBill: january })
        expect(await stored()).toBe(false)
      })

      it("asks the same when a planned transfer is settled without an entry", async () => {
        const plan = itemRow("Card payment", {
          ...({ entryKind: "move", label: "move", toAccountId: card } as const),
          ...{ amount: 3_000_00, startsOn: "2027-01-22", rule: { repeats: "once" } },
        })
        await openAt(now, { items: [plan] })
        await app.assumeBills()
        await app.saveEntry(bought(700_00, "2027-01-10"))
        app.clock.today = "2027-01-23"
        await app.assumeBills()
        const before = await held()
        const date = "2027-01-22"
        const paid = { itemId: plan.id, date, result: "paid" } as const
        expect(await refusal(app.settle(paid))).toBe(
          "The bill of Everyday card was taken as paid already. Say first that it has not gone out yet.",
        )
        expect(await held()).toEqual(before)
        await app.settle({ ...paid, entry: transfer({ date, paysBill: january }) })
        expect(await held()).toEqual({ ...before, bank: 14_000_00, card: 2_300_00 })
      })

      it("is an entry like any other two bills later, and refuses one beside it", async () => {
        app.clock.today = "2027-02-22"
        await app.saveEntry(bought(100_00, "2027-02-10"))
        for (let run = 0; run < 2; run++) await app.assumeBills()
        const old = transfer({ amount: 500_00, date: "2027-01-07" })
        for (const paysBill of [undefined, null]) {
          const said = paysBill === undefined ? old : { ...old, paysBill }
          expect(await refusal(app.saveEntry(said))).toBe(
            "The bill of Everyday card from then was taken as paid. Change that payment instead.",
          )
        }
        const [first] = (await app.rows("transactions"))
          .filter(({ assumed }) => assumed)
          .toSorted((a, b) => (a.date < b.date ? -1 : 1))
        if (first === undefined) throw new Error("nothing is assumed")
        const { id, version, date } = first
        await app.saveEntry(transfer({ id, version, amount: 2_900_00, date }))
        // What it lacked is on the older of the last two, and that follows.
        expect((await took()).toSorted((a, b) => a - b)).toEqual([800_00])
        expect(await left()).toEqual([100_00, 0])
      })
    })

    it("refuses one of its statement day beside it, however old, once that was confirmed", async () => {
      await openAt("2027-01-04", {
        accounts: [...(start.accounts ?? []), accountRow("Second bank", { position: 2 })],
        balanceChecks: [...(start.balanceChecks ?? []), checkRow("Second bank", 9_000_00)],
      })
      const early = transfer({ amount: 100_00, date: billed })
      await app.saveEntry(early)
      app.clock.now += 1
      await app.confirmStatement({
        ...{ accountId: card, statementDate: billed, amount: 2_900_00, nextBill: [] },
      })
      for (const day of [now, "2027-02-21", "2027-02-21"] as const) {
        app.clock.today = day
        app.clock.now += 1
        await app.assumeBills()
      }
      // Once these are there, no look at the card from December is needed for its last two bills.
      for (const [day, statementDate] of [
        ["2027-02-21", "2027-01-20"],
        ["2027-04-21", "2027-03-20"],
        ["2027-04-21", "2027-04-20"],
      ] as const) {
        app.clock.today = day
        await app.confirmStatement({ accountId: card, statementDate, amount: 0, nextBill: [] })
      }
      const before = await held()
      expect(await refusal(app.saveEntry(transfer({ date: billed })))).toBe(
        "The bill of Everyday card from then was taken as paid. Change that payment instead.",
      )
      expect(await held()).toEqual(before)
      // One that was there before the statement stays where it was, also from another bank.
      await app.saveEntry({ ...early, version: 1, accountId: idOf("Second bank") })
      expect(await held()).toEqual({ ...before, bank: before.bank + 100_00 })
      // One that the figure of the statement held already paid the bill before.
      await app.saveEntry(transfer({ date: billed, toBeforeCheck: true }))
      expect(await held()).toEqual({ ...before, bank: before.bank - 2_900_00 })
    })

    describe("a long time ago", () => {
      const taken =
        "The bill of Everyday card from then was taken as paid. Change that payment instead."
      const january: DateKey = "2027-01-20"
      const confirm = (statementDate: DateKey, amount: number) =>
        app.confirmStatement({ accountId: card, statementDate, amount, nextBill: [] })
      /** Lets the job run on a day. */
      const passTo = async (day: DateKey) => {
        app.clock.today = day
        app.clock.now += 1
        for (let run = 0; run < 2; run++) await app.assumeBills()
        await app.makeStatements()
      }

      it("refuses one that was typed after the next statement and is dated back to it", async () => {
        await openAt("2027-01-04")
        await confirm(billed, 3_000_00)
        await passTo(now)
        await app.saveEntry(bought(3_000_00, "2027-01-10"))
        await passTo("2027-01-21")
        await confirm(january, 3_000_00)
        app.clock.now += 1
        const real = transfer({ date: january })
        await app.saveEntry({ ...real, paysBill: january })
        await passTo("2027-03-21")
        const before = await held()
        for (const date of [billed, "2027-01-15"] as const) {
          expect(await refusal(app.saveEntry({ ...real, version: 1, date }))).toBe(taken)
        }
        expect(await held()).toEqual(before)
      })

      it("refuses one that the figure of its statement held once that is taken back", async () => {
        await openAt("2027-01-04")
        await confirm(billed, 3_000_00)
        await passTo(now)
        await passTo("2027-04-21")
        const early = transfer({ date: billed })
        await app.saveEntry({ ...early, toBeforeCheck: true })
        const before = await held()
        expect(await refusal(app.saveEntry({ ...early, version: 1 }))).toBe(taken)
        expect(await held()).toEqual(before)
      })

      describe("and Undo, once the bill is not among the last two any more", () => {
        /** Says that a transfer paid the bill, and stands on the last day on which that is worked out. */
        const settled = async (change: Partial<EntryInput> = {}) => {
          const real = transfer({ date: "2027-01-06", ...change })
          await app.saveEntry({ ...real, paysBill: change.amount === undefined ? billed : null })
          await passTo("2027-02-20")
          return { id: real.id, version: 1 }
        }
        const undoneOn = async (day: DateKey, done: { changeId: string | null }) => {
          app.clock.today = day
          app.clock.now += 2000
          await app.undo(done)
        }

        it("gives a deleted payment back in the place of the assumed one", async () => {
          const real = await settled()
          const before = await held()
          const removed = await app.removeEntry(real)
          expect(await guesses()).toBe(1)
          await undoneOn("2027-02-21", removed)
          expect([await held(), await guesses()]).toEqual([before, 0])
        })

        it("does so also for one that reached the card before the next statement of its day", async () => {
          const real = transfer({ date: january })
          app.clock.today = january
          await app.saveEntry({ ...real, paysBill: billed })
          await passTo("2027-01-21")
          await confirm(january, 0)
          await passTo("2027-02-20")
          const before = await held()
          const removed = await app.removeEntry({ id: real.id, version: 1 })
          const assumed = await guesses()
          await undoneOn("2027-02-21", removed)
          expect([assumed, await held(), await guesses()]).toEqual([1, before, 0])
        })

        it("keeps the assumed one beside a part from before its statement, whose bank was put right", async () => {
          await openAt(billed, {
            accounts: [...(start.accounts ?? []), accountRow("Second bank", { position: 2 })],
            balanceChecks: [...(start.balanceChecks ?? []), checkRow("Second bank", 9_000_00)],
          })
          const part = transfer({ amount: 100_00, date: billed })
          await app.saveEntry(part)
          await passTo("2026-12-21")
          await confirm(billed, 2_900_00)
          await passTo("2027-01-09")
          for (const day of ["2027-01-20", "2027-02-20", "2027-03-20", "2027-04-20"] as const) {
            await passTo(addDays(day, 1))
            await confirm(day, 0)
          }
          await app.saveEntry({ ...part, version: 1, accountId: idOf("Second bank") })
          const before = await held()
          const [there, assumed] = [await app.account("Second bank"), await guesses()]
          const removed = await app.removeEntry({ id: part.id, version: 2 })
          await undoneOn("2027-04-21", removed)
          expect([await held(), await guesses()]).toEqual([before, assumed])
          expect((await app.account("Second bank")).balance).toBe(there.balance)
        })

        const days = { statementDay: 20, dueDay: 8 }
        const about = {
          ...{ id: card, name: "Everyday card", typeId: typeOf("Credit card").id },
          ...{ behaviour: typeOf("Credit card").behaviour, colour: "ink" as const },
        }
        /** Adds the card on 25 December, with what its bill of the 20th was. */
        const addCard = async () => {
          await openAt("2026-12-25", {
            accounts: [accountRow("Main bank"), accountRow("Second bank", { position: 1 })],
            balanceChecks: [checkRow("Main bank", 20_000_00), checkRow("Second bank", 9_000_00)],
            transactions: [],
            items: [],
          })
          await app.saveAccount({
            ...{ ...about, version: 0, opening: 3_000_00 },
            details: { ...days, paidFromId: bank, billed: 3_000_00 },
          })
          app.clock.now += 1
        }

        it("does so also for the bill that the card was added with, whatever was changed since", async () => {
          await addCard()
          const real = transfer({ date: billed })
          await app.saveEntry({ ...real, paysBill: billed })
          await passTo(now)
          await app.saveAccount({
            ...{ ...about, version: 1, opening: null },
            details: { ...days, paidFromId: idOf("Second bank") },
          })
          await passTo("2027-01-21")
          await confirm(january, 3_000_00)
          await passTo("2027-02-20")
          const before = await held()
          const removed = await app.removeEntry({ id: real.id, version: 1 })
          await undoneOn("2027-02-21", removed)
          expect(await held()).toEqual(before)
        })

        it("lets one of the day of that bill go to another day in its time, however old it is", async () => {
          await addCard()
          const part = transfer({ amount: 100_00, date: billed })
          await app.saveEntry({ ...part, paysBill: null })
          await passTo("2027-01-09")
          for (const day of ["2027-01-20", "2027-02-20", "2027-03-20", "2027-04-20"] as const) {
            await passTo(addDays(day, 1))
            await confirm(day, 0)
          }
          await app.saveEntry({ ...part, version: 1, date: "2027-01-04" })
          expect(await app.rows("transactions")).toContainEqual(
            expect.objectContaining({ id: part.id, date: "2027-01-04" }),
          )
        })

        it("gives one that is not for the bill back beside it", async () => {
          const real = await settled({ amount: 500_00 })
          const before = await held()
          await undoneOn("2027-02-21", await app.removeEntry(real))
          expect([await held(), await guesses()]).toEqual([before, 1])
        })

        const assumed = async () => {
          const [guess] = (await app.rows("transactions")).filter((row) => row.assumed)
          if (guess === undefined) throw new Error("nothing is assumed")
          return guess
        }

        it.each(["deleted", "changed"] as const)(
          "gives an assumed one that was %s back, beside one that is not for the bill",
          async (what) => {
            await settled({ amount: 500_00 })
            await passTo("2027-02-21")
            const before = await held()
            const { id, version, date } = await assumed()
            const done =
              what === "deleted"
                ? await app.removeEntry({ id, version })
                : await app.saveEntry(transfer({ id, version, date, amount: 100_00 }))
            expect(
              (await app.rows("transactions")).some((row) => row.assumed && row.id === id),
            ).toBe(false)
            await undoneOn("2027-02-22", done)
            expect([await held(), await guesses()]).toEqual([before, 1])
          },
        )

        it("does not bring the assumed one back beside a payment recorded since", async () => {
          await passTo("2027-02-21")
          const guess = await assumed()
          const removed = await app.removeEntry({ id: guess.id, version: guess.version })
          await app.saveEntry(transfer({ date: "2027-01-06" }))
          const before = await held()
          expect(await refusal(app.undo(removed))).toBe(
            "A payment of this bill was recorded since, so it cannot be undone.",
          )
          expect(await held()).toEqual(before)
        })
      })

      describe("when the statement after it is corrected", () => {
        /** A payment of the statement day, typed after that statement, on 20 February. */
        const paidOnTheDay = async () => {
          await passTo(now)
          await app.saveEntry(bought(700_00, "2027-01-10"))
          await passTo("2027-02-20")
          const seen = await confirm(january, 700_00)
          app.clock.now += 1
          const real = transfer({ date: january, amount: 700_00 })
          await app.saveEntry({ ...real, paysBill: january })
          expect([await held(), await guesses()]).toEqual([{ bank: 16_300_00, card: 0 }, 1])
          return { seen, real }
        }

        it("gives way to a payment that is of its time then, until Undo", async () => {
          await paidOnTheDay()
          await passTo("2027-02-21")
          const before = await held()
          const saved = await confirm(january, 0)
          expect([await held(), await guesses()]).toEqual([{ bank: 19_300_00, card: 0 }, 0])
          app.clock.now += 1
          await app.undo(saved)
          expect([await held(), await guesses()]).toEqual([before, 1])
        })

        it("does so also when the first look at that statement is taken back", async () => {
          const { seen } = await paidOnTheDay()
          await passTo("2027-02-21")
          await app.undo(seen)
          // The ₹3,000 that December lacks then are on the bill of January, which was due since.
          const assumed = (await app.rows("transactions")).filter((row) => row.assumed)
          expect(assumed).toMatchObject([{ date: "2027-02-08", amount: 3_000_00 }])
          expect(await held()).toEqual({ bank: 16_300_00, card: 0 })
        })

        it("stays beside one that is not for the bill", async () => {
          const { real } = await paidOnTheDay()
          await app.saveEntry({ ...real, version: 1, paysBill: null })
          await passTo("2027-02-21")
          await confirm(january, 0)
          expect(await guesses()).toBe(1)
        })
      })

      it("refuses one of the days that the bill had, whatever days the card has since", async () => {
        await app.makeStatements()
        await passTo("2027-03-21")
        const { version, name, typeId, behaviour, colour, counts, limit } =
          await app.account("Everyday card")
        await app.saveAccount({
          ...{ id: card, version, name, typeId, behaviour, colour, opening: null },
          details: { counts, limit, statementDay: 10, dueDay: 28, paidFromId: bank },
        })
        expect(await refusal(app.saveEntry(transfer({ date: "2027-01-15" })))).toBe(taken)
      })

      it("refuses one beside what was assumed on the last day that this could be", async () => {
        await openAt(now, { transactions: [], items: [] })
        await app.makeStatements()
        await passTo("2027-02-20")
        await app.saveEntry(bought(3_000_00, "2026-12-10"))
        await passTo("2027-02-21")
        expect(await held()).toEqual({ bank: 17_000_00, card: 0 })
        expect(await refusal(app.saveEntry(transfer({ date: billDue })))).toBe(taken)
      })

      it("refuses one after the change that kept the days of the bill was undone", async () => {
        const { version, name, typeId, behaviour, colour, counts, limit } =
          await app.account("Everyday card")
        const saved = await app.saveAccount({
          ...{ id: card, version, name, typeId, behaviour, colour, opening: null },
          details: { counts, limit, statementDay: 10, dueDay: 28, paidFromId: bank },
        })
        await app.assumeBills()
        await app.undo(saved)
        app.clock.today = "2027-02-21"
        expect(await refusal(app.saveEntry(transfer({ date: billDue })))).toBe(taken)
      })
    })

    it("says that a payment cannot be undone once it was deleted", async () => {
      await openAt(now, { transactions: [], items: [] })
      const real = transfer()
      const saved = await app.saveEntry(real)
      await app.removeEntry({ id: real.id, version: 1 })
      expect(await refusal(app.undo(saved))).toBe(
        "This was changed again since, so it cannot be undone.",
      )
    })

    describe("and a planned transfer", () => {
      const planned = (startsOn: DateKey) =>
        itemRow("Card payment", {
          ...({ entryKind: "move", label: "move", toAccountId: card } as const),
          ...{ amount: 3_000_00, startsOn, rule: { repeats: "once" } },
        })

      it.each([
        ["in time", ["2027-01-06", "2027-01-09"]],
        ["late", ["2027-01-12"]],
      ] as const)("due before it, is the payment, whether the job comes %s", async (_, days) => {
        await openAt(now, { items: [planned("2027-01-05")] })
        for (const day of days) {
          app.clock.today = day
          await app.assumeBills()
        }
        expect(await app.rows("transactions")).toContainEqual(
          expect.objectContaining({ itemId: planned("2027-01-05").id, amount: 3_000_00 }),
        )
        expect(await took()).toEqual([3_000_00])
        expect(await held()).toEqual({ bank: 17_000_00, card: 0 })
        expect(await app.assumeBills()).toEqual({ settled: 0 })
      })

      it("takes the place of what was assumed, once a person says that it was paid", async () => {
        const plan = planned("2027-01-05")
        await openAt("2027-01-04", { items: [plan] })
        app.clock.today = "2027-01-06"
        await app.assumeBills()
        const date = { itemId: plan.id, date: "2027-01-05" } as const
        await app.settle({ ...date, result: "reopened" })
        app.clock.today = now
        await app.assumeBills()
        expect((await guess()).itemId).toBeNull()
        await app.settle({ ...date, result: "paid" })
        expect(await took()).toEqual([])
        expect(await held()).toEqual({ bank: 17_000_00, card: 0 })
      })

      it("due after it, waits for a person", async () => {
        await openAt(now, { items: [planned("2027-01-11")] })
        for (let run = 0; run < 3; run++) await app.assumeBills()
        expect((await guess()).itemId).toBeNull()
        expect(await app.rows("settlements")).toMatchObject([
          { date: "2027-01-11", result: "reopened" },
        ])
      })

      it("of the next bill leaves it alone", async () => {
        await app.saveEntry(bought(700_00, "2027-01-10"))
        app.clock.today = "2027-02-05"
        const entry = transfer({ amount: 700_00, date: "2027-02-05", paysBill: "2027-01-20" })
        await app.saveEntry(entry)
        await app.saveEntry({ ...entry, version: 1, amount: 900_00 })
        expect(await took()).toEqual([3_000_00])
        expect(await held()).toEqual({ bank: 16_100_00, card: 200_00 })
      })
    })
  })
})
