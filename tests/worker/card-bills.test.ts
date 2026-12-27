import { env } from "cloudflare:workers"
import * as fc from "fast-check"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { type EntryInput, nextBill, openBills } from "../../src/modules/money/domain"
import { addDays, type DateKey } from "../../src/shared/date"
import { AppError } from "../../src/shared/errors"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  billRow,
  cardRow,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  settlementRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import { type MoneyApp, openMoney } from "../memory/money-app"
import type { Start } from "../memory/world"
import { moneyWorlds, refusal } from "./money-worlds"

/*
 * Christmas Day 2026. ₹3,000 of shoes were bought with the everyday card on the 10th, so its bill of
 * the 20th is ₹3,000, due on 8 January. The main bank held ₹20,000 on 20 December and pays it.
 */

const [bank, card] = [idOf("Main bank"), idOf("Everyday card")]
const billed = "2026-12-20"
const due = "2027-01-08"
const charge = (name: string, amount: number, date: DateKey) =>
  entryRow(name, { accountId: card, amount, date })

const start: Start = {
  accountTypes: startTypes,
  accounts: [accountRow("Main bank"), cardRow("Everyday card", { position: 1 })],
  balanceChecks: [
    checkRow("Main bank", 20_000_00),
    checkRow("Everyday card", 0, { date: "2026-12-01" }),
  ],
  categories: startCategories,
  transactions: [charge("Shoes", 3_000_00, "2026-12-10")],
}
const withRows = (change: Start): Start => ({
  ...start,
  ...change,
  balanceChecks: [...(start.balanceChecks ?? []), ...(change.balanceChecks ?? [])],
  transactions: [...(start.transactions ?? []), ...(change.transactions ?? [])],
})

const transfer = (change: Partial<EntryInput> = {}): EntryInput => ({
  id: newId(),
  version: 0,
  kind: "move",
  accountId: bank,
  toAccountId: card,
  amount: 3_000_00,
  date: "2026-12-25",
  note: "",
  categoryId: null,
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

describe.each(moneyWorlds)("the bill of a card, in %s", (_, open) => {
  let app: MoneyApp
  beforeEach(async () => {
    app = await open(start)
  })
  const held = async (name = "Everyday card") => (await app.account(name)).balance
  /** What is left on each bill, and what the one that is still growing has on it. */
  const left = async () => {
    const { bills, accounts, today } = await app.snapshot()
    const state = accounts.find(({ account }) => account.id === card)
    if (state?.account.holder !== "me" || state.account.card === null) throw new Error("no card")
    const all = openBills(bills, -state.balance)
    const account = { ...state.account, card: state.account.card }
    return {
      open: Object.fromEntries(all.map((bill) => [bill.statementDate, bill.left])),
      next: nextBill(account, all, -state.balance, today).amount,
    }
  }
  const payments = async () =>
    (await app.rows("transactions")).filter(({ toAccountId }) => toAccountId === card)
  const stored = async (day = billed) =>
    (await app.rows("cardStatements")).find(({ statementDate }) => statementDate === day)
  const pay = (entry: EntryInput, whole = true) =>
    app.payBill({ cardId: card, statementDate: billed, entry, whole })
  const reopen = () => app.reopenBill({ cardId: card, statementDate: billed })
  const confirm = (amount: number, nextBill: string[] = []) =>
    app.confirmStatement({ accountId: card, statementDate: billed, amount, nextBill })

  describe("is made", () => {
    it("once its day has ended, with everything that was bought on it", async () => {
      app = await open(withRows({ transactions: [charge("Late show", 240_00, billed)] }))
      app.clock.today = billed
      expect(await app.makeStatements()).toEqual({ made: 0 })
      app.clock.today = "2026-12-21"
      expect(await app.makeStatements()).toEqual({ made: 1 })
      expect(await app.makeStatements()).toEqual({ made: 0 })
      expect(await app.rows("cardStatements")).toMatchObject([
        { accountId: card, statementDate: billed, dueDate: due, amount: 3_240_00 },
      ])
      expect(await stored()).toMatchObject({
        ...{ confirmed: false, reopened: false, transactionId: null },
      })
    })

    it("and follows an old entry that is corrected, until somebody has confirmed it", async () => {
      await app.makeStatements()
      const forgotten = { kind: "out", toAccountId: null, accountId: card, amount: 500_00 } as const
      const categoryId = startCategories[0]?.id ?? null
      const old = transfer({ ...forgotten, categoryId, date: "2026-12-15" })
      await app.saveEntry(old)
      expect(await left()).toEqual({ open: { [billed]: 3_500_00 }, next: 0 })
      await confirm(3_500_00)
      await app.saveEntry({ ...old, id: newId() })
      expect(await left()).toEqual({ open: { [billed]: 3_500_00 }, next: 0 })
    })

    it.each<[string, Start]>([
      ["has no charges", { ...start, transactions: [] }],
      [
        "is in credit",
        withRows({
          transactions: [{ ...charge("Refund", 3_500_00, "2026-12-12"), kind: "back" }],
        }),
      ],
      [
        "has a later one, as its day was changed",
        {
          ...start,
          accounts: [accountRow("Main bank"), cardRow("Everyday card", { statementDay: 15 })],
          cardStatements: [billRow("Everyday card")],
        },
      ],
    ])("not for a card that %s", async (_case, from) => {
      app = await open(from)
      expect(await app.makeStatements()).toEqual({ made: 0 })
    })
  })

  describe("is paid", () => {
    it("whole, which moves the money and is not spent a second time", async () => {
      const entry = transfer()
      const saved = await pay(entry)
      expect(saved.balances).toEqual([
        { accountId: bank, balance: 17_000_00 },
        { accountId: card, balance: 0 },
      ])
      expect(await payments()).toMatchObject([{ id: entry.id, assumed: false, itemId: null }])
      expect(await left()).toEqual({ open: {}, next: 0 })
      expect(await stored()).toMatchObject({ transactionId: entry.id, reopened: false })
      expect((await app.snapshot()).everydayToday).toEqual({})
      app.clock.today = "2027-01-09"
      expect(await app.assumeBills()).toEqual({ settled: 0 })
    })

    it("in part, which leaves the rest due, and only that is assumed later", async () => {
      await pay(transfer({ amount: 1_000_00 }), false)
      expect(await left()).toEqual({ open: { [billed]: 2_000_00 }, next: 0 })
      app.clock.today = "2027-01-09"
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect((await payments()).map(({ amount }) => amount).sort()).toEqual([1_000_00, 2_000_00])
      expect(await held()).toBe(0)
      expect(await held("Main bank")).toBe(17_000_00)
    })

    it("and can be undone, the transfer and the bill together", async () => {
      await app.makeStatements()
      const saved = await pay(transfer())
      await app.undo(saved)
      expect(await payments()).toEqual([])
      expect(await stored()).toMatchObject({ transactionId: null })
      expect(await left()).toEqual({ open: { [billed]: 3_000_00 }, next: 0 })
    })

    it("once, when a second device pays it too", async () => {
      const said = await Promise.all([
        refusal(again(() => pay(transfer()))),
        refusal(again(() => pay(transfer()))),
      ])
      expect(said.toSorted()).toEqual([
        "This bill is paid already. You will find the payment under All entries.",
        "stored",
      ])
      expect(await payments()).toHaveLength(1)
      // Nor in part.
      expect(await refusal(pay(transfer({ amount: 500_00 }), false))).toMatch(/^This bill is paid/)
      expect(await held()).toBe(0)
    })

    it("once, when the answer was lost and the request comes again", async () => {
      const entry = transfer()
      await pay(entry)
      expect(await pay(entry)).toMatchObject({ changeId: null })
      expect(await payments()).toHaveLength(1)
      expect(await refusal(pay({ ...entry, amount: 100_00 }))).toMatch(/^This was saved already/)
    })

    it("not with an amount that was right before something else changed", async () => {
      const forgotten = { kind: "out", toAccountId: null, accountId: card, amount: 500_00 } as const
      const categoryId = startCategories[0]?.id ?? null
      await app.saveEntry(transfer({ ...forgotten, categoryId, date: "2026-12-15" }))
      expect(await refusal(pay(transfer()))).toBe(
        "What is left on this bill has changed. Look at it again.",
      )
      expect(await payments()).toEqual([])
      await pay(transfer({ amount: 3_500_00 }))
      expect(await held()).toBe(0)
    })

    it.each<[string, Partial<EntryInput>, string]>([
      ["to nobody", { kind: "out", toAccountId: null }, "This does not go to the card."],
      ["from the card", { accountId: card, toAccountId: bank }, "This does not go to the card."],
      [
        "before the bill was closed",
        { date: billed },
        "The bill counts what was paid up to its last day. Choose a later day.",
      ],
      ["on a day to come", { date: "2026-12-26" }, "This day is still to come."],
    ])("not %s", async (_case, change, message) => {
      expect(await refusal(pay(transfer(change)))).toBe(message)
      expect(await payments()).toEqual([])
    })

    it("not when there is no such bill", async () => {
      const none = { cardId: card, statementDate: "2026-12-19", whole: false } as const
      expect(await refusal(app.payBill({ ...none, entry: transfer() }))).toBe(
        "This bill is not there any more.",
      )
    })
  })

  describe("with a balance that held the payment already", () => {
    it("of the card, keeps what the card owes and settles the bill", async () => {
      // Paid in the app of the bank on the 24th. ₹500 was bought since, and the card was checked.
      app = await open(
        withRows({
          balanceChecks: [checkRow("Everyday card", -500_00, { date: "2026-12-24" })],
          transactions: [charge("Dinner", 500_00, "2026-12-22")],
        }),
      )
      await pay(transfer({ date: "2026-12-24", toBeforeCheck: true }), false)
      expect(await held()).toBe(-500_00)
      expect(await held("Main bank")).toBe(17_000_00)
      expect(await left()).toEqual({ open: {}, next: 500_00 })
      expect(await app.assumeBills()).toEqual({ settled: 0 })
    })

    it("of the bank, keeps what the bank has and lowers what the card owes", async () => {
      app = await open(
        withRows({ balanceChecks: [checkRow("Main bank", 17_000_00, { date: "2026-12-24" })] }),
      )
      await pay(transfer({ date: "2026-12-24", beforeCheck: true }))
      expect(await held("Main bank")).toBe(17_000_00)
      expect(await held()).toBe(0)
      expect(await left()).toEqual({ open: {}, next: 0 })
    })
  })

  describe("by the time that has passed", () => {
    beforeEach(() => {
      app.clock.today = "2027-01-09"
    })

    it("is taken as paid the day after it was due, once, and moves the money once", async () => {
      app.clock.today = due
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      app.clock.today = "2027-01-09"
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      const [guess] = await payments()
      expect(guess).toMatchObject({
        ...{ kind: "move", accountId: bank, amount: 3_000_00, date: due, assumed: true },
        ...{ itemId: null, categoryId: null },
      })
      expect(await stored()).toMatchObject({ transactionId: guess?.id })
      expect(await held()).toBe(0)
      expect(await held("Main bank")).toBe(17_000_00)
      expect(await left()).toEqual({ open: {}, next: 0 })
    })

    it("comes after what repeats, in the next run", async () => {
      const on5th = { startsOn: "2027-01-05" } as const
      app = await open({ ...start, items: [itemRow("Internet", on5th)] })
      app.clock.today = "2027-01-09"
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect(await payments()).toEqual([])
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect(await payments()).toHaveLength(1)
    })

    it("waits for a person when the card was checked since, and still owed it", async () => {
      app = await open(
        withRows({ balanceChecks: [checkRow("Everyday card", -3_000_00, { date: "2027-01-09" })] }),
      )
      app.clock.today = "2027-01-10"
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      expect(await left()).toEqual({ open: { [billed]: 3_000_00 }, next: 0 })
    })

    it.each([
      ["early", "2027-01-05"],
      ["late", "2027-01-09"],
    ] as const)("gives way to the real payment, %s", async (_when, date) => {
      await app.assumeBills()
      const entry = transfer({ date })
      const saved = await pay(entry)
      expect(await payments()).toMatchObject([{ id: entry.id, assumed: false, date }])
      expect(await stored()).toMatchObject({ transactionId: entry.id })
      expect(await held()).toBe(0)
      expect(await held("Main bank")).toBe(17_000_00)

      await app.undo(saved)
      expect(await payments()).toMatchObject([{ assumed: true }])
      expect(await stored()).toMatchObject({ transactionId: (await payments())[0]?.id })
    })

    it("gives way to a part, and the rest is not assumed again", async () => {
      await app.assumeBills()
      await pay(transfer({ amount: 1_000_00, date: "2027-01-08" }), false)
      expect(await payments()).toHaveLength(1)
      expect(await left()).toEqual({ open: { [billed]: 2_000_00 }, next: 0 })
      expect(await stored()).toMatchObject({ transactionId: null, reopened: true })
      expect(await app.assumeBills()).toEqual({ settled: 0 })
    })

    it("stays when the first part is sent again, as the answer to it was lost", async () => {
      app.clock.today = "2026-12-25"
      const part = transfer({ amount: 1_000_00 })
      await pay(part, false)
      app.clock.today = "2027-01-09"
      await app.assumeBills()
      expect(await pay(part, false)).toMatchObject({ changeId: null })
      expect(await payments()).toHaveLength(2)
      expect(await held()).toBe(0)
    })

    it("gives way to a transfer that was there already", async () => {
      const move = { kind: "move", toAccountId: card, amount: 3_000_00 } as const
      app = await open(
        withRows({
          transactions: [
            entryRow("Guess", { ...move, date: due, assumed: true }),
            entryRow("Real", { ...move, date: "2027-01-07" }),
          ],
          cardStatements: [
            billRow("Everyday card", { confirmed: false, transactionId: idOf("Guess") }),
          ],
        }),
      )
      app.clock.today = "2027-01-09"
      expect(await held()).toBe(3_000_00)
      await pay(transfer({ id: idOf("Real"), version: 1, date: "2027-01-07" }))
      expect(await payments()).toMatchObject([{ id: idOf("Real") }])
      expect(await stored()).toMatchObject({ transactionId: idOf("Real") })
      expect(await held()).toBe(0)
    })
  })

  describe("that is paid after the next one was made", () => {
    const january = "2027-01-20"
    beforeEach(async () => {
      app = await open(withRows({ transactions: [charge("Books", 700_00, "2027-01-05")] }))
      app.clock.today = "2027-01-22"
    })

    it.each([
      ["before the new one", "2027-01-10"],
      ["after the new one", "2027-01-22"],
    ] as const)("on a day %s, is on neither of them", async (_when, date) => {
      await app.makeStatements()
      expect(await left()).toEqual({ open: { [january]: 3_700_00 }, next: 0 })
      app = await open(
        withRows({
          transactions: [charge("Books", 700_00, "2027-01-05")],
          cardStatements: [billRow("Everyday card", { confirmed: false })],
        }),
      )
      app.clock.today = "2027-01-22"
      await app.makeStatements()
      expect(await left()).toEqual({ open: { [billed]: 3_000_00, [january]: 700_00 }, next: 0 })
      await pay(transfer({ date }))
      expect(await left()).toEqual({ open: { [january]: 700_00 }, next: 0 })
      expect(await held()).toBe(-700_00)
      expect(await stored()).toMatchObject({ transactionId: (await payments())[0]?.id })
      expect(await stored(january)).toMatchObject({ transactionId: null })
    })

    it("and was assumed, gives way to it, and only the new one is left", async () => {
      app = await open(
        withRows({
          transactions: [charge("Books", 700_00, "2027-01-05")],
          cardStatements: [billRow("Everyday card", { confirmed: false })],
        }),
      )
      app.clock.today = "2027-01-22"
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      await app.makeStatements()
      expect(await stored(january)).toMatchObject({ amount: 700_00 })
      await pay(transfer({ date: "2027-01-22" }))
      expect(await payments()).toHaveLength(1)
      expect(await left()).toEqual({ open: { [january]: 700_00 }, next: 0 })
      expect(await held()).toBe(-700_00)
    })
  })

  it("waits for an older one that is not paid yet, as every payment lowers that first", async () => {
    app = await open(
      withRows({
        transactions: [charge("Books", 700_00, "2027-01-05")],
        cardStatements: [billRow("Everyday card", { confirmed: false, reopened: true })],
      }),
    )
    app.clock.today = "2027-02-09"
    const january = "2027-01-20"
    expect(await left()).toEqual({ open: { [billed]: 3_000_00, [january]: 700_00 }, next: 0 })
    expect(await app.assumeBills()).toEqual({ settled: 0 })
    const entry = transfer({ amount: 700_00, date: "2027-02-08" })
    const newer = { cardId: card, statementDate: january, entry, whole: true } as const
    expect(await refusal(app.payBill(newer))).toBe(
      "An older bill of this card is still open. Pay that one first.",
    )
    await pay(transfer({ date: "2027-02-08" }))
    expect(await app.assumeBills()).toEqual({ settled: 1 })
    expect(await left()).toEqual({ open: {}, next: 0 })
  })

  describe("as not paid yet", () => {
    beforeEach(() => {
      app.clock.today = "2027-01-09"
    })

    it("opens it again, and time never settles it", async () => {
      await app.assumeBills()
      const saved = await reopen()
      expect(saved.balances).toEqual([
        { accountId: bank, balance: 20_000_00 },
        { accountId: card, balance: -3_000_00 },
      ])
      expect(await payments()).toEqual([])
      expect(await stored()).toMatchObject({ reopened: true, transactionId: null })
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      expect(await left()).toEqual({ open: { [billed]: 3_000_00 }, next: 0 })
      expect(await reopen()).toMatchObject({ changeId: null })

      await app.undo(saved)
      expect(await payments()).toMatchObject([{ assumed: true }])
      expect(await stored()).toMatchObject({ reopened: false })
    })

    it("holds for one that was not assumed yet, and it can be paid later", async () => {
      await reopen()
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      await pay(transfer({ date: "2027-01-09" }))
      expect(await left()).toEqual({ open: {}, next: 0 })
    })

    it("is refused for one that a person has paid", async () => {
      await pay(transfer({ date: "2027-01-07" }))
      expect(await refusal(reopen())).toBe(
        "This bill is paid already. You will find the payment under All entries.",
      )
    })
  })

  describe("whose payment is changed", () => {
    let entry: EntryInput
    const seen = () => ({ id: entry.id, version: 1 })
    beforeEach(async () => {
      entry = transfer()
      await pay(entry)
    })

    it("before it is due, is due again and assumed on its day", async () => {
      await app.removeEntry(seen())
      expect(await left()).toEqual({ open: { [billed]: 3_000_00 }, next: 0 })
      expect(await stored()).toMatchObject({ transactionId: null, reopened: false })
      app.clock.today = "2027-01-09"
      expect(await app.assumeBills()).toEqual({ settled: 1 })
    })

    it("after it was due, by deleting it, is open and never assumed again", async () => {
      app.clock.today = "2027-01-09"
      const saved = await app.removeEntry(seen())
      expect(await stored()).toMatchObject({ transactionId: null, reopened: true })
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      await app.undo(saved)
      expect(await stored()).toMatchObject({ transactionId: entry.id, reopened: false })
    })

    it("after it was due, to less, has the rest open", async () => {
      app.clock.today = "2027-01-09"
      await app.saveEntry({ ...entry, version: 1, amount: 1_000_00 })
      expect(await left()).toEqual({ open: { [billed]: 2_000_00 }, next: 0 })
      expect(await stored()).toMatchObject({ transactionId: null, reopened: true })
      await app.saveEntry({ ...entry, version: 2 })
      expect(await stored()).toMatchObject({ transactionId: entry.id })
      expect(await left()).toEqual({ open: {}, next: 0 })
    })

    it("in its note only, stays paid by it", async () => {
      await app.saveEntry({ ...entry, version: 1, note: "From the bank's app" })
      expect(await stored()).toMatchObject({ transactionId: entry.id, version: 1 })
    })
  })

  it("from long ago lets go of a payment that is deleted", async () => {
    const months = ["2026-09-20", "2026-10-20", "2026-11-20"] as const
    app = await open(
      withRows({
        transactions: [
          entryRow("Old payment", {
            ...{ kind: "move", toAccountId: card, amount: 900_00, date: "2026-10-05" },
          }),
        ],
        cardStatements: months.map((statementDate) =>
          billRow("Everyday card", {
            ...{ statementDate, dueDate: "2026-10-08", amount: 900_00 },
            transactionId: statementDate === months[0] ? idOf("Old payment") : null,
          }),
        ),
      }),
    )
    const saved = await app.removeEntry({ id: idOf("Old payment"), version: 1 })
    expect(await payments()).toEqual([])
    expect(await stored(months[0])).toMatchObject({ transactionId: null })
    await app.undo(saved)
    expect(await stored(months[0])).toMatchObject({ transactionId: idOf("Old payment") })
  })

  it("lets go of the payment of an item that is not made after all", async () => {
    const repeating = itemRow("Card payment", {
      ...{ entryKind: "move", label: "move", toAccountId: card, amount: 3_000_00 },
      ...{ startsOn: "2027-01-05" },
    })
    app = await open({ ...start, items: [repeating] })
    app.clock.today = "2027-01-06"
    expect(await app.assumeBills()).toEqual({ settled: 1 })
    expect(await stored()).toMatchObject({ transactionId: (await payments())[0]?.id })
    await app.settle({ itemId: repeating.id, date: "2027-01-05", result: "skipped" })
    expect(await payments()).toEqual([])
    expect(await stored()).toMatchObject({ transactionId: null })
    expect(await left()).toEqual({ open: { [billed]: 3_000_00 }, next: 0 })
  })

  describe("against the real statement", () => {
    it("that says the same, is confirmed and checks the card", async () => {
      const saved = await confirm(3_000_00)
      expect(saved.balances).toEqual([{ accountId: card, balance: -3_000_00 }])
      expect(await stored()).toMatchObject({ confirmed: true, amount: 3_000_00, dueDate: due })
      expect(await app.rows("balanceChecks")).toContainEqual(
        expect.objectContaining({
          ...{ accountId: card, amount: -3_000_00, date: billed, ofStatement: true, gap: 0 },
        }),
      )
      expect(await confirm(3_000_00)).toMatchObject({ changeId: null })
      expect(await app.rows("balanceChecks")).toHaveLength(3)

      await app.undo(saved)
      expect(await app.rows("balanceChecks")).toHaveLength(2)
      expect(await stored()).toBeUndefined()
    })

    it("that says more, moves what is owed with it", async () => {
      await confirm(3_200_00)
      expect(await left()).toEqual({ open: { [billed]: 3_200_00 }, next: 0 })
      expect(await held()).toBe(-3_200_00)
      expect(await app.rows("balanceChecks")).toContainEqual(
        expect.objectContaining({ amount: -3_200_00, gap: -200_00 }),
      )
      // Somebody read it wrong the first time.
      await confirm(3_100_00)
      expect(await held()).toBe(-3_100_00)
      expect(await left()).toEqual({ open: { [billed]: 3_100_00 }, next: 0 })
    })

    it("that says less, puts the charges that came late on the next one", async () => {
      app = await open(
        withRows({
          transactions: [
            charge("Dinner", 400_00, "2026-12-19"),
            charge("Tea", 60_00, "2026-12-18"),
          ],
        }),
      )
      await confirm(3_060_00, [idOf("Dinner")])
      expect(await left()).toEqual({ open: { [billed]: 3_060_00 }, next: 400_00 })
      expect(await held()).toBe(-3_460_00)
      expect(await app.rows("balanceChecks")).toContainEqual(
        expect.objectContaining({ ofStatement: true, gap: 0 }),
      )
      // It was the tea.
      await confirm(3_400_00, [idOf("Tea")])
      expect(await left()).toEqual({ open: { [billed]: 3_400_00 }, next: 60_00 })
      expect(await held()).toBe(-3_460_00)
    })

    it("is not asked about a charge from longer ago", async () => {
      expect(await refusal(confirm(2_000_00, [idOf("Shoes")]))).toBe(
        "Only what was charged in the last days of the bill can go on the next one.",
      )
    })

    it("does not change what a later check of the card says", async () => {
      app = await open(
        withRows({
          balanceChecks: [checkRow("Everyday card", -800_00, { date: "2026-12-24" })],
        }),
      )
      const saved = await confirm(3_200_00)
      expect(saved.balances).toEqual([{ accountId: card, balance: -800_00 }])
      expect(await held()).toBe(-800_00)
      expect(await left()).toEqual({ open: { [billed]: 800_00 }, next: 0 })
    })

    it("is refused before its day has ended, and for a card that is not there", async () => {
      app.clock.today = billed
      expect(await refusal(confirm(3_000_00))).toBe("This bill is not there any more.")
      const nowhere = {
        accountId: bank,
        statementDate: billed,
        amount: 1_00,
        nextBill: [],
      } as const
      expect(await refusal(app.confirmStatement({ ...nowhere, nextBill: [] }))).toBe(
        "This bill is not there any more.",
      )
    })

    it("that says more than the one after it knew, opens that one again too", async () => {
      const january = "2027-01-20"
      app = await open(
        withRows({
          transactions: [
            charge("Books", 700_00, "2027-01-05"),
            entryRow("Paid", {
              ...{ kind: "move", toAccountId: card, amount: 3_700_00, date: "2027-01-21" },
            }),
          ],
          cardStatements: [
            billRow("Everyday card", { confirmed: false }),
            billRow("Everyday card", {
              ...{ statementDate: january, dueDate: "2027-02-08", amount: 3_700_00 },
              ...{ confirmed: false, transactionId: idOf("Paid") },
            }),
          ],
        }),
      )
      app.clock.today = "2027-01-22"
      expect(await left()).toEqual({ open: {}, next: 0 })
      await confirm(3_200_00)
      expect(await left()).toEqual({ open: { [january]: 200_00 }, next: 0 })
      expect(await stored(january)).toMatchObject({ transactionId: null })
    })

    it("that says less than was assumed, shows the closed account again that paid it", async () => {
      const paidFromId = idOf("Second bank")
      app = await open({
        ...start,
        accounts: [
          accountRow("Main bank", { closedAt: 1 }),
          cardRow("Everyday card", { position: 1, paidFromId }),
          accountRow("Second bank", { position: 2 }),
        ],
        balanceChecks: [
          checkRow("Main bank", 3_000_00),
          checkRow("Second bank", 0),
          checkRow("Everyday card", 0, { date: "2026-12-01" }),
        ],
        transactions: [
          ...(start.transactions ?? []),
          entryRow("Guess", {
            ...{ kind: "move", accountId: bank, toAccountId: card, amount: 3_000_00, date: due },
            assumed: true,
          }),
        ],
      })
      app.clock.today = "2027-01-09"
      const saved = await confirm(2_000_00)
      expect(saved.reopened).toEqual(["Main bank"])
      expect(await app.account("Main bank")).toMatchObject({ closed: false, balance: 1_000_00 })
      await app.undo(saved)
      expect(await app.account("Main bank")).toMatchObject({ closed: true, balance: 0 })
    })

    it("that says more than was assumed, leaves only the difference to assume", async () => {
      app.clock.today = "2027-01-09"
      await app.assumeBills()
      await confirm(3_200_00)
      expect(await left()).toEqual({ open: { [billed]: 200_00 }, next: 0 })
      expect(await stored()).toMatchObject({ transactionId: null, reopened: false })
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect(await held()).toBe(0)
      expect((await payments()).map(({ amount }) => amount).sort()).toEqual([200_00, 3_000_00])
      // The real payment takes the place of both.
      await pay(transfer({ amount: 3_200_00, date: "2027-01-08" }))
      expect(await payments()).toHaveLength(1)
      expect(await held()).toBe(0)
    })
  })

  it("the job and a person at the same moment leave one payment", async () => {
    for (let round = 0; round < 4; round++) {
      app = await open(start)
      app.clock.today = "2027-01-09"
      const entry = transfer({ date: "2027-01-08" })
      const both = [() => again(() => app.assumeBills()), () => again(() => pay(entry))]
      await Promise.all((round % 2 === 0 ? both : both.toReversed()).map((run) => run()))
      expect(await payments()).toMatchObject([{ id: entry.id, assumed: false }])
      expect(await held()).toBe(0)
    }
  })
})

it("the real payment for an assumed one stays within the statements of one request", async () => {
  const [, open] = moneyWorlds[0]
  const app = await open({
    ...start,
    items: [itemRow("Internet", { startsOn: "2026-12-05", endsOn: "2026-12-05" })],
    transactions: [
      ...(start.transactions ?? []),
      entryRow("Internet paid 2026-12-05", { itemId: idOf("Internet"), date: "2026-12-05" }),
    ],
    settlements: [settlementRow("Internet", "2026-12-05")],
  })
  app.clock.today = "2027-01-09"
  expect(await app.assumeBills()).toEqual({ settled: 1 })
  const batch = vi.spyOn(env.DB, "batch")
  const entry = transfer({ date: "2027-01-08" })
  await app.payBill({ cardId: card, statementDate: billed, entry, whole: true })
  const sent = batch.mock.calls.reduce((sum, [statements]) => sum + statements.length, 0)
  batch.mockRestore()
  // The access check takes two more.
  expect(sent).toBeLessThanOrEqual(18)
})

/** What people and the job do, in any order. What is not possible at that moment is refused. */
const anyAct = fc.record({
  act: fc.constantFrom("pay", "part", "charge", "remove", "reopen", "confirm", "job", "job"),
  later: fc.nat(16),
  amount: fc.integer({ min: 1, max: 4_000 }).map((rupees) => rupees * 100),
  back: fc.nat(12),
  which: fc.nat(5),
})

// In parts, so that none comes near its time on a slow computer.
it.each([1, 2, 3])(
  "no order of what is done loses money or leaves time behind, part %i",
  async () => {
    await fc.assert(
      fc.property(fc.array(anyAct, { minLength: 4, maxLength: 14 }), async (acts) => {
        const app = await openMoney(start)
        const bills = async () => {
          const { bills: all, accounts } = await app.snapshot()
          const owed = -(accounts.find(({ account }) => account.id === card)?.balance ?? 0)
          return { all, owed, open: openBills(all, owed) }
        }
        for (const { act, later, amount, back, which } of acts) {
          app.clock.today = addDays(app.clock.today, later)
          const { today } = app.clock
          const { all, open } = await bills()
          const { statementDate = billed } = all[which % Math.max(1, all.length)] ?? {}
          const bill = { cardId: card, statementDate }
          const date = addDays(today, -back)
          const entries = await app.rows("transactions")
          const run = {
            pay: () => {
              const left = open.find((one) => one.statementDate === statementDate)?.left ?? amount
              return app.payBill({ ...bill, entry: transfer({ amount: left, date }), whole: true })
            },
            part: () => app.payBill({ ...bill, entry: transfer({ amount, date }), whole: false }),
            charge: () => {
              const categoryId = startCategories[0]?.id ?? null
              const about = { kind: "out", accountId: card, toAccountId: null, categoryId } as const
              return app.saveEntry(transfer({ ...about, amount, date }))
            },
            remove: () => {
              const { id, version } = entries[which % entries.length] ?? { id: newId(), version: 1 }
              return app.removeEntry({ id, version })
            },
            reopen: () => app.reopenBill(bill),
            confirm: () =>
              app.confirmStatement({ accountId: card, statementDate, amount, nextBill: [] }),
            job: async () => {
              // A new bill can make the next one the oldest, so the job comes a second time.
              for (let time = 0; time < 2; time++) {
                let runs = 0
                while ((await app.assumeBills()).settled > 0) expect(++runs).toBeLessThan(5)
                await app.makeStatements()
              }
            },
          }[act]
          const saved = await run().catch((error: unknown) => {
            if (!(error instanceof AppError)) throw error
          })
          if (saved !== undefined && "balances" in saved) {
            for (const { accountId, balance } of saved.balances) {
              const { accounts } = await app.snapshot()
              expect(accounts.find(({ account }) => account.id === accountId)?.balance).toBe(
                balance,
              )
            }
          }

          const after = await bills()
          const stillLeft = new Map(after.open.map((one) => [one.statementDate, one]))
          const kept = new Set((await app.rows("transactions")).map(({ id }) => id))
          for (const row of await app.rows("cardStatements")) {
            if (row.transactionId === null) continue
            expect(kept).toContain(row.transactionId)
            expect(stillLeft.has(row.statementDate)).toBe(false)
          }
          // After the job only what somebody said, or a check, keeps an overdue bill open.
          const [oldest] = after.open
          if (act === "job" && oldest !== undefined && oldest.dueDate < today) {
            const checks = (await app.rows("balanceChecks")).filter((one) => one.accountId === card)
            const isChecked = checks.some(({ date: on }) => on > oldest.dueDate)
            expect(oldest.reopened || isChecked).toBe(true)
          }
        }
      }),
      { numRuns: 50 },
    )
  },
)
