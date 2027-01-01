import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  type AccountInput,
  cardBills,
  type EntryInput,
  nextBill,
  openBill,
} from "../../src/modules/money/domain"
import type { DateKey } from "../../src/shared/date"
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
import type { MoneyApp } from "../memory/money-app"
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
  /** What is left on the bill that is open, and what the one that is still growing has on it. */
  const left = async () => {
    const { cards, accounts, today } = await app.snapshot()
    const state = accounts.find(({ account }) => account.id === card)
    const facts = cards.find(({ accountId }) => accountId === card)
    if (state?.account.holder !== "me" || state.account.card === null || !facts) {
      throw new Error("no card")
    }
    const bill = openBill(cardBills(facts, today))
    const known = { owed: 0 - state.balance, left: bill?.left ?? 0 }
    return {
      open: bill ? { [bill.statementDate]: bill.left } : {},
      next: nextBill({ card: state.account.card }, facts, known, today).amount,
    }
  }
  const payments = async () =>
    (await app.rows("transactions")).filter(({ toAccountId }) => toAccountId === card)
  const stored = async (day = billed) =>
    (await app.rows("cardStatements")).find(({ statementDate }) => statementDate === day)
  const pay = (entry: EntryInput, statementDate: DateKey = billed) =>
    app.payBill({ cardId: card, statementDate, entry })
  /** A payment of an amount that somebody typed. */
  const payPart = (entry: EntryInput) => app.saveEntry({ ...entry, paysBill: billed })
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
        ...{ confirmed: false, reopened: false, endsOn: null, paidFromId: null },
      })
    })

    it("together with the one before it when a run was missed", async () => {
      app = await open(withRows({ transactions: [charge("Books", 700_00, "2027-01-05")] }))
      app.clock.today = "2027-01-22"
      expect(await app.makeStatements()).toEqual({ made: 2 })
      expect((await app.rows("cardStatements")).map((row) => row.statementDate).sort()).toEqual([
        ...[billed, "2027-01-20"],
      ])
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
      expect(await app.rows("cardStatements")).toEqual([])
      expect((await app.snapshot()).everydayToday).toEqual({})
      app.clock.today = "2027-01-09"
      expect(await app.assumeBills()).toEqual({ settled: 0 })
    })

    it("in part, which leaves the rest open for a person", async () => {
      await payPart(transfer({ amount: 1_000_00 }))
      expect(await left()).toEqual({ open: { [billed]: 2_000_00 }, next: 0 })
      app.clock.today = "2027-01-09"
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      expect(await held("Main bank")).toBe(19_000_00)
      await pay(transfer({ amount: 2_000_00, date: "2027-01-09" }))
      expect(await left()).toEqual({ open: {}, next: 0 })
    })

    it("and can be undone", async () => {
      await app.makeStatements()
      const saved = await pay(transfer())
      await app.undo(saved)
      expect(await payments()).toEqual([])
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
      const none = { cardId: card, statementDate: "2026-12-19" } as const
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
      await payPart(transfer({ date: "2026-12-24", toBeforeCheck: true }))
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
      // Made when that day was over in India, whenever the job came.
      expect(guess?.enteredAt).toBe(Date.parse("2027-01-08T18:30:00Z"))
      expect(await held()).toBe(0)
      expect(await held("Main bank")).toBe(17_000_00)
      expect(await left()).toEqual({ open: {}, next: 0 })
    })

    it("comes together with what repeats", async () => {
      const on5th = { startsOn: "2027-01-05" } as const
      app = await open({ ...start, items: [itemRow("Internet", on5th)] })
      app.clock.today = "2027-01-09"
      expect(await app.assumeBills()).toEqual({ settled: 2 })
      expect(await payments()).toHaveLength(1)
      expect(await app.assumeBills()).toEqual({ settled: 0 })
    })

    it("is shown as paid before the job has come", async () => {
      expect(await held()).toBe(0)
      expect(await held("Main bank")).toBe(17_000_00)
      expect(await left()).toEqual({ open: {}, next: 0 })
      expect(await payments()).toEqual([])
      // Whatever somebody saves on the card stores it too.
      const categoryId = startCategories[0]?.id ?? null
      const bought = { kind: "out", accountId: card, toAccountId: null, categoryId } as const
      const saved = await app.saveEntry(transfer({ ...bought, amount: 100_00, date: "2027-01-09" }))
      expect(await payments()).toMatchObject([{ assumed: true, amount: 3_000_00 }])
      // And Undo puts back what was there. The job stores it again, as time has passed.
      await app.undo(saved)
      expect(await payments()).toEqual([])
      expect(await left()).toEqual({ open: {}, next: 0 })
      expect(await app.assumeBills()).toEqual({ settled: 1 })
    })

    const planned = itemRow("To the card", {
      ...({ entryKind: "move", label: "move", categoryId: null, toAccountId: card } as const),
      ...{ amount: 3_000_00, rule: { repeats: "once" }, startsOn: "2027-02-19" },
    })

    it.each(["2027-02-20", "2027-02-21", "2027-03-01", "2027-04-02"] as const)(
      "may be what a transfer pays, also when the job comes back only on %s",
      async (day) => {
        app = await open(withRows({ items: [planned] }))
        app.clock.today = "2027-01-21"
        await app.assumeBills()
        await app.makeStatements()
        app.clock.today = day
        await app.assumeBills()
        expect(await app.rows("settlements")).toMatchObject([
          { date: "2027-02-19", result: "reopened" },
        ])
        expect(await held("Main bank")).toBe(17_000_00)
      },
    )

    it("may be what a transfer pays, also from before the last look at the card", async () => {
      const more = [charge("Shirt", 500_00, "2027-01-15"), charge("Socks", 500_00, "2027-02-15")]
      const looks = [checkRow("Everyday card", 0, { id: newId(), date: "2027-01-10" })]
      const early = { ...planned, startsOn: "2027-02-01" } as const
      app = await open(withRows({ items: [early], transactions: more, balanceChecks: looks }))
      app.clock.today = "2027-01-21"
      await app.assumeBills()
      // Both bills since have a row then, as when somebody compares them with their statements.
      app.clock.today = "2027-02-25"
      await app.makeStatements()
      app.clock.today = "2027-04-02"
      await app.assumeBills()
      expect(await app.rows("settlements")).toMatchObject([
        { date: "2027-02-01", result: "reopened" },
      ])
    })

    it.each(["2027-02-20", "2027-04-02"] as const)(
      "is not what a transfer pays when nothing was owed, and the job comes on %s",
      async (day) => {
        app = await open({ ...start, items: [planned], transactions: [] })
        app.clock.today = day
        await app.assumeBills()
        expect(await app.rows("settlements")).toMatchObject([
          { date: "2027-02-19", result: "paid" },
        ])
        expect([await held("Main bank"), await held()]).toEqual([17_000_00, 3_000_00])
      },
    )

    it("stands also when the card was checked since and still owed it", async () => {
      app = await open(
        withRows({ balanceChecks: [checkRow("Everyday card", -3_000_00, { date: "2027-01-09" })] }),
      )
      app.clock.today = "2027-01-10"
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      // It errs towards less money, and is one tap away from right.
      expect(await held("Main bank")).toBe(17_000_00)
      await reopen()
      expect(await held("Main bank")).toBe(20_000_00)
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
      expect(await held()).toBe(0)
      expect(await held("Main bank")).toBe(17_000_00)

      await app.undo(saved)
      expect(await payments()).toMatchObject([{ assumed: true }])
    })

    it("gives way to a part, and the rest is not assumed again", async () => {
      await app.assumeBills()
      const part = transfer({ amount: 1_000_00, date: "2027-01-08" })
      await payPart(part)
      expect(await payments()).toHaveLength(1)
      expect(await left()).toEqual({ open: { [billed]: 2_000_00 }, next: 0 })
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      // Sent again, as the answer to it was lost.
      expect(await payPart(part)).toMatchObject({ changeId: null })
      expect(await payments()).toHaveLength(1)
    })
  })

  describe("once the next one is out", () => {
    const january = "2027-01-20"
    const books = withRows({ transactions: [charge("Books", 700_00, "2027-01-05")] })

    it("is on it with what it still lacked, and only that one can be paid", async () => {
      app = await open(books)
      app.clock.today = "2027-01-15"
      await reopen()
      app.clock.today = "2027-01-22"
      await app.makeStatements()
      expect(await left()).toEqual({ open: { [january]: 3_700_00 }, next: 0 })
      expect(await refusal(pay(transfer({ date: "2027-01-22" })))).toBe(
        "This bill is paid already. You will find the payment under All entries.",
      )
      await pay(transfer({ amount: 3_700_00, date: "2027-01-22" }), january)
      expect(await held()).toBe(0)
      expect(await left()).toEqual({ open: {}, next: 0 })
    })

    it("leaves only the newer one open when it was taken as paid", async () => {
      app = await open(books)
      app.clock.today = "2027-01-22"
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect(await left()).toEqual({ open: { [january]: 700_00 }, next: 0 })
      await pay(transfer({ amount: 700_00, date: "2027-01-22" }), january)
      expect(await payments()).toHaveLength(2)
      expect(await held()).toBe(0)
    })
  })

  describe("when the terms of the card change", () => {
    /** The form of the card, with something else in it. */
    const change = async (details: Partial<AccountInput["details"]>) => {
      const found = await app.account("Everyday card")
      const { id, version, name, typeId, behaviour, colour, counts, limit } = found
      return app.saveAccount({
        ...{ id, version, name, typeId, behaviour, colour, opening: null },
        details: { counts, limit, ...found.card, ...details },
      })
    }

    it("keeps its days and who paid it, and Undo forgets them", async () => {
      app = await open({
        ...start,
        accounts: [...(start.accounts ?? []), accountRow("Second bank", { position: 2 })],
        balanceChecks: [...(start.balanceChecks ?? []), checkRow("Second bank", 9_000_00)],
      })
      app.clock.today = "2027-01-12"
      await app.assumeBills()
      const terms = { statementDay: 10, dueDay: 28, paidFromId: idOf("Second bank") }
      await app.undo(await change(terms))
      expect(await stored()).toMatchObject({ dueDate: due, endsOn: null, paidFromId: null })
      await change(terms)
      expect(await stored()).toMatchObject({
        ...{ dueDate: due, endsOn: "2027-02-10", paidFromId: bank },
      })
      const [guess] = await payments()
      expect(guess).toMatchObject({ accountId: bank, date: due, amount: 3_000_00 })
      // It leaves the same account when it goes and comes back.
      const real = transfer({ amount: 100_00, date: "2027-01-12" })
      await payPart(real)
      await app.removeEntry({ id: real.id, version: 1 })
      expect(await payments()).toMatchObject([{ accountId: bank, date: due, assumed: true }])
    })

    it.each([
      ["opens it again when the job finds what it paid", "Old bank", false],
      ["leaves it closed when its name is taken", "Main bank", true],
    ])("had a payer that is closed: %s", async (__, name, closed) => {
      const paidFromId = idOf("Second bank")
      app = await open({
        ...start,
        accounts: [
          accountRow("Main bank", { closedAt: 1 }),
          cardRow("Everyday card", { position: 1, paidFromId }),
          { ...accountRow(name, { position: 2 }), id: paidFromId },
        ],
        balanceChecks: [
          checkRow("Main bank", 0),
          checkRow("Second bank", 9_000_00),
          checkRow("Everyday card", 0, { date: "2026-12-01" }),
        ],
        cardStatements: [
          billRow("Everyday card", { confirmed: false, endsOn: "2027-01-20", paidFromId: bank }),
        ],
      })
      app.clock.today = "2027-01-09"
      expect(await app.assumeBills()).toEqual({ settled: 1 })
      expect(await payments()).toMatchObject([{ accountId: bank, amount: 3_000_00 }])
      const old = (await app.rows("accounts")).find(({ id }) => id === bank)
      expect(old?.closedAt !== null).toBe(closed)
    })

    it("is paid by the new account when it was not due yet", async () => {
      app = await open({
        ...start,
        accounts: [...(start.accounts ?? []), accountRow("Second bank", { position: 2 })],
        balanceChecks: [...(start.balanceChecks ?? []), checkRow("Second bank", 9_000_00)],
      })
      await change({ paidFromId: idOf("Second bank") })
      expect(await stored()).toMatchObject({ paidFromId: null, endsOn: "2027-01-20" })
      app.clock.today = "2027-01-09"
      await app.assumeBills()
      expect(await payments()).toMatchObject([{ accountId: idOf("Second bank") }])
    })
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
      expect(await stored()).toMatchObject({ reopened: true })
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

  it("lets go of the payment of an item that is not made after all", async () => {
    const repeating = itemRow("Card payment", {
      ...{ entryKind: "move", label: "move", toAccountId: card, amount: 3_000_00 },
      ...{ startsOn: "2027-01-05" },
    })
    app = await open({ ...start, items: [repeating] })
    app.clock.today = "2027-01-06"
    expect(await app.assumeBills()).toEqual({ settled: 1 })
    expect(await left()).toEqual({ open: {}, next: 0 })
    await app.settle({ itemId: repeating.id, date: "2027-01-05", result: "skipped" })
    expect(await payments()).toEqual([])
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

    it("is looked at anew only for what was typed for its day on this card", async () => {
      const cards = [cardRow("Everyday card", { position: 1 }), cardRow("Travel card")]
      const balanceChecks = [checkRow("Travel card", 0, { date: "2026-12-01" })]
      app = await open(withRows({ accounts: [accountRow("Main bank"), ...cards], balanceChecks }))
      const categoryId = startCategories[0]?.id ?? null
      const tea = {
        kind: "out",
        toAccountId: null,
        categoryId,
        amount: 60_00,
        date: billed,
      } as const
      await confirm(3_000_00)
      app.clock.now += 1000
      await app.saveEntry(transfer({ ...tea, accountId: idOf("Travel card") }))
      expect(await confirm(3_000_00)).toMatchObject({ changeId: null })
      await app.saveEntry(transfer({ ...tea, accountId: card }))
      expect(await held()).toBe(-3_060_00)
      const saved = await confirm(3_000_00)
      expect(await held()).toBe(-3_000_00)
      await app.undo(saved)
      expect(await held()).toBe(-3_060_00)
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
        // The card has been paid from another account since.
        cardStatements: [
          billRow("Everyday card", { confirmed: false, endsOn: "2027-01-20", paidFromId: bank }),
        ],
      })
      app.clock.today = "2027-01-09"
      const saved = await confirm(2_000_00)
      expect(saved.reopened).toEqual(["Main bank"])
      expect(await app.account("Main bank")).toMatchObject({ closed: false, balance: 1_000_00 })
      await app.undo(saved)
      expect(await app.account("Main bank")).toMatchObject({ closed: true, balance: 0 })
    })

    it("that says more than was assumed, moves that up with it", async () => {
      app.clock.today = "2027-01-09"
      await app.assumeBills()
      await confirm(3_200_00)
      expect(await left()).toEqual({ open: {}, next: 0 })
      expect(await payments()).toMatchObject([{ amount: 3_200_00, assumed: true }])
      expect(await held()).toBe(0)
      await pay(transfer({ amount: 3_200_00, date: "2027-01-08" }))
      expect(await payments()).toMatchObject([{ amount: 3_200_00, assumed: false }])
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
  await app.payBill({ cardId: card, statementDate: billed, entry })
  const sent = batch.mock.calls.reduce((sum, [statements]) => sum + statements.length, 0)
  batch.mockRestore()
  // The access check takes two more.
  expect(sent).toBeLessThanOrEqual(18)
})
