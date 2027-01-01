import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { matchesOf } from "../../src/modules/entry/domain"
import {
  type AccountInput,
  cardBills,
  cardFacts,
  entryFrom,
  interestAddedUpTo,
  nextBill,
  openBill,
} from "../../src/modules/money/domain"
import {
  clearedLoans,
  debtOf,
  knownFrom,
  type MoneySnapshot,
  nextPayment,
  occurrences,
  openOccurrences,
  plannedUntil,
  planFor,
  raised,
  safeToSpend,
} from "../../src/modules/timeline/domain"
import { addDays, type DateKey } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  cardRow,
  categoryRow,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  settlementRow,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { overAt } from "../fixtures/timeline"
import { settingsRow } from "../fixtures/settings"
import { checkFor, rowsFor } from "../helpers/check-balance"
import { expectTooLate } from "../helpers/too-late"
import type { MoneyApp } from "../memory/money-app"
import { moneyWorlds, refusal } from "./money-worlds"

/** What the form sends for a new account of a type that the app starts with. */
const newAccount = (
  name: string,
  type: string,
  details: AccountInput["details"] = {},
  opening = 0,
): AccountInput => ({
  id: newId(),
  version: 0,
  name,
  typeId: typeOf(type).id,
  behaviour: typeOf(type).behaviour,
  colour: "ink",
  opening,
  details,
})
const cardDetails = { statementDay: 20, dueDay: 8, paidFromId: idOf("Main bank") }
const loanDetails = {
  rateBps: 1200,
  payment: 2_000_00,
  paymentDay: 5,
  paidFromId: idOf("Main bank"),
}

describe.each(moneyWorlds)("accounts in %s", (_, open) => {
  let app: MoneyApp

  beforeEach(async () => {
    app = await open({
      accountTypes: startTypes,
      accounts: [accountRow("Main bank"), accountRow("Second bank", { position: 1 })],
      balanceChecks: [checkRow("Main bank", 5_000_00), checkRow("Second bank", 0)],
      settings: [
        settingsRow({ payAccountId: idOf("Main bank"), incomeAccountId: idOf("Main bank") }),
      ],
    })
  })

  /** The form as it opens for an account that is there. */
  const edit = async (name: string, change: Partial<AccountInput> = {}): Promise<AccountInput> => {
    const { id, version, typeId, colour, counts, card, limit, loan, payment } =
      await app.account(name)
    const type = (await app.lists()).types.find((one) => one.id === (change.typeId ?? typeId))
    const details: AccountInput["details"] = {
      counts,
      ...(card && { ...card, limit }),
      ...(loan &&
        payment && {
          rateBps: loan.rateBps,
          paymentDay: loan.paymentDay,
          payment: payment.amount,
          paidFromId: payment.paidFromId,
        }),
    }
    const behaviour = type?.behaviour ?? "spend"
    return { id, version, name, typeId, behaviour, colour, opening: null, details, ...change }
  }
  const close = async (name: string, insteadId: string | null = null) => {
    const { id, version } = await app.account(name)
    return app.closeAccount({ id, version, insteadId })
  }

  describe("a new one", () => {
    it("has what it holds from its first check, and stands last", async () => {
      await app.saveAccount(newAccount("Joint account", "Bank account", { counts: false }, 700_00))
      const { accounts } = await app.lists()
      expect(accounts.map(({ name }) => name)).toEqual([
        "Main bank",
        "Second bank",
        "Joint account",
      ])
      expect(accounts[2]).toMatchObject({ balance: 700_00, counts: false, version: 1 })
      expect(await app.rows("balanceChecks")).toContainEqual(
        expect.objectContaining({ amount: 700_00, date: "2026-12-25", gap: 0, ofStatement: false }),
      )
    })

    it("is one account when the answer got lost and the request comes again", async () => {
      const joint = newAccount("Joint account", "Bank account")
      await app.saveAccount(joint)
      expect(await app.saveAccount(joint)).toEqual({ changeId: null })
      expect((await app.lists()).accounts).toHaveLength(3)
    })

    it("becomes the usual one, and the one for income, when there was none", async () => {
      app = await open({ accountTypes: startTypes })
      const cash = newAccount("Cash", "Cash")
      const bank = newAccount("Main bank", "Bank account")
      await app.saveAccount(newAccount("Savings", "Savings"))
      expect(await app.lists()).toMatchObject({ payAccountId: null, incomeAccountId: null })
      const added = await app.saveAccount(cash)
      // Income rarely arrives in notes.
      expect(await app.lists()).toMatchObject({ payAccountId: cash.id, incomeAccountId: null })
      await app.undo(added)
      expect(await app.lists()).toMatchObject({ payAccountId: null, accounts: [{}] })
      await app.saveAccount(bank)
      expect(await app.lists()).toMatchObject({ payAccountId: bank.id, incomeAccountId: bank.id })
    })

    it("is refused when its type works in another way by now", async () => {
      const card = newAccount("Card", "Credit card", { ...cardDetails, billed: 3_00 }, 5_00)
      await app.saveType({ ...typeOf("Credit card"), behaviour: "spend" })
      expect(await refusal(app.saveAccount(card))).toBe(
        "This type works in another way now. Choose it again.",
      )
      expect((await app.lists()).accounts).toHaveLength(2)
    })

    it("that is a card has what is owed, and of that what is billed", async () => {
      const card = newAccount(
        "Everyday card",
        "Credit card",
        { ...cardDetails, billed: 3_000_00, limit: 1_00_000_00 },
        5_000_00,
      )
      await app.saveAccount(card)
      const listed = await app.account("Everyday card")
      expect(listed).toMatchObject({
        balance: -5_000_00,
        limit: 1_00_000_00,
        card: { statementDay: 20, dueDay: 8 },
      })
      const statements = await app.rows("cardStatements")
      expect(statements).toMatchObject([
        { statementDate: "2026-12-20", dueDate: "2027-01-08", confirmed: true, reopened: false },
      ])
      const { card: terms } = listed
      if (terms === null) throw new Error("no card")
      const account = { ...listed, card: terms }
      const checks = await app.rows("balanceChecks")
      const own = checks.filter(({ accountId }) => accountId === card.id)
      const today = "2026-12-25"
      const facts = cardFacts({ account, statements, checks: own, entries: [] }, today, overAt)
      const bill = openBill(cardBills(facts, today))
      expect(bill).toMatchObject({ left: 3_000_00, dueDate: "2027-01-08" })
      const known = { owed: 5_000_00, left: bill?.left ?? 0 }
      expect(nextBill(account, facts, known, today)).toMatchObject({ amount: 2_000_00 })
    })

    it("has a bill that waits for a person when its due day has passed already", async () => {
      const late = { ...cardDetails, statementDay: 1, dueDay: 20, billed: 100_00 }
      await app.saveAccount(newAccount("Online card", "Credit card", late, 100_00))
      expect(await app.rows("cardStatements")).toMatchObject([
        { statementDate: "2026-12-01", dueDate: "2026-12-20", reopened: true },
      ])
    })

    it("that is a loan has its payment as an item that repeats", async () => {
      await app.saveAccount(newAccount("Bike loan", "Loan", loanDetails, 60_000_00))
      expect(await app.account("Bike loan")).toMatchObject({
        balance: -60_000_00,
        loan: { rateBps: 1200, paymentDay: 5 },
        payment: { amount: 2_000_00, paidFromId: idOf("Main bank") },
      })
      expect(await app.rows("items")).toMatchObject([
        {
          entryKind: "move",
          label: "loan",
          name: "Bike loan",
          accountId: idOf("Main bank"),
          startsOn: "2027-01-05",
          rule: { repeats: "month", every: 1, day: 5 },
        },
      ])
    })

    it("can be undone, with everything that came with it", async () => {
      const loan = await app.saveAccount(newAccount("Bike loan", "Loan", loanDetails, 60_000_00))
      await app.undo(loan)
      const billed = { ...cardDetails, billed: 1_00 }
      await app.undo(await app.saveAccount(newAccount("Card", "Credit card", billed, 1_00)))
      expect((await app.lists()).accounts).toHaveLength(2)
      for (const table of ["items", "cardStatements"] as const) {
        expect(await app.rows(table)).toEqual([])
      }
    })
  })

  describe("a form that is not right", () => {
    const card = (details: AccountInput["details"], opening = 0) =>
      newAccount("Card", "Credit card", { ...cardDetails, ...details }, opening)

    it.each<[string, AccountInput, string, string]>([
      [
        "a name in use",
        newAccount(" MAIN  bank", "Cash"),
        "name",
        "You already have an account with that name.",
      ],
      [
        "no type that exists",
        { ...newAccount("A", "Cash"), typeId: newId() },
        "typeId",
        "Choose a type.",
      ],
      [
        "no opening amount",
        { ...newAccount("A", "Cash"), opening: null },
        "opening",
        "Enter an amount, or 0.",
      ],
      [
        "a card without a payer",
        newAccount("Card", "Credit card", { statementDay: 1, dueDay: 2 }),
        "paidFromId",
        "Choose the account that pays it.",
      ],
      [
        "a payer that does not exist",
        card({ paidFromId: newId() }),
        "paidFromId",
        "Choose the account that pays it.",
      ],
      [
        "a bill above what is owed",
        card({ billed: 200_00 }, 100_00),
        "billed",
        "The bill cannot be more than you owe.",
      ],
      [
        "a loan without a payment",
        newAccount("Loan", "Loan", { paymentDay: 1 }),
        "payment",
        "Enter what you pay each month.",
      ],
      [
        "a loan without its day",
        newAccount("Loan", "Loan", { payment: 100_00 }),
        "paymentDay",
        "Use days from 1 to 28, so every month has them.",
      ],
    ])("is refused for %s, and says at which field", async (_what, input, field, message) => {
      await expect(app.saveAccount(input)).rejects.toMatchObject({
        code: "rule",
        detail: { [field]: message },
      })
      expect(await app.revision()).toBe(0)
    })

    it("cannot have a card or a loan paid by a card", async () => {
      const everyday = newAccount("Everyday card", "Credit card", cardDetails)
      await app.saveAccount(everyday)
      const byCard = newAccount("Loan", "Loan", { ...loanDetails, paidFromId: everyday.id })
      expect(await refusal(app.saveAccount(byCard))).toBe("Choose the account that pays it.")
    })
  })

  describe("a change", () => {
    it("keeps the figures and changes the rest", async () => {
      await app.saveAccount(await edit("Main bank", { name: "Salary account", colour: "teal" }))
      expect(await app.account("Salary account")).toMatchObject({
        id: idOf("Main bank"),
        colour: "teal",
        balance: 5_000_00,
        version: 2,
      })
      expect(await app.rows("balanceChecks")).toHaveLength(2)
    })

    it("lets an account keep its own name", async () => {
      expect(await refusal(app.saveAccount(await edit("Main bank", { name: "main bank" })))).toBe(
        "stored",
      )
    })

    it("goes from money to spend to money set aside, and back", async () => {
      const savings = { typeId: typeOf("Savings").id }
      await app.saveAccount(await edit("Second bank", savings))
      expect(await app.account("Second bank")).toMatchObject({ behaviour: "aside" })
      await app.saveAccount(await edit("Second bank", { typeId: typeOf("Wallet").id }))
      expect(await app.account("Second bank")).toMatchObject({ behaviour: "spend" })
    })

    it("becomes the usual one when it is the first that can be spent from", async () => {
      app = await open({ accountTypes: startTypes })
      const first = newAccount("First", "Savings")
      await app.saveAccount(first)
      await app.saveAccount(await edit("First", { typeId: typeOf("Bank account").id }))
      expect(await app.lists()).toMatchObject({ payAccountId: first.id, incomeAccountId: first.id })
    })

    it("lets another one take over when the usual one is set aside", async () => {
      const aside = await app.saveAccount(await edit("Main bank", { typeId: typeOf("Savings").id }))
      const second = { payAccountId: idOf("Second bank"), incomeAccountId: idOf("Second bank") }
      expect(await app.lists()).toMatchObject(second)
      await app.undo(aside)
      expect(await app.lists()).toMatchObject({ payAccountId: idOf("Main bank") })
    })

    it("does not set the only money to spend aside", async () => {
      await close("Second bank")
      const savings = await edit("Main bank", { typeId: typeOf("Savings").id })
      expect(await refusal(app.saveAccount(savings))).toBe(
        "It is the only account you can spend from. Add another one first.",
      )
    })

    it.each(["Credit card", "Loan"])(
      "never makes it a %s, or the other way round",
      async (type) => {
        const details = type === "Loan" ? loanDetails : cardDetails
        const never =
          "A card or a loan stays one, because every past payment would change its meaning."
        const bank = await edit("Second bank", { typeId: typeOf(type).id, details })
        expect(await refusal(app.saveAccount(bank))).toBe(never)
        await app.saveAccount(newAccount("Owed", type, details, 1_00))
        const owed = await edit("Owed", { typeId: typeOf("Bank account").id })
        expect(await refusal(app.saveAccount(owed))).toBe(never)
      },
    )

    it("of a card changes its days, payer and limit", async () => {
      await app.saveAccount(newAccount("Card", "Credit card", cardDetails))
      const details = { statementDay: 1, dueDay: 15, paidFromId: idOf("Second bank"), limit: 9_00 }
      await app.saveAccount(await edit("Card", { details }))
      expect(await app.account("Card")).toMatchObject({
        card: { statementDay: 1, dueDay: 15, paidFromId: idOf("Second bank") },
        limit: 9_00,
      })
    })

    it("is refused when another device has closed the account meanwhile", async () => {
      const open = await edit("Second bank", { colour: "clay" })
      await app.saveAccount(newAccount("Card", "Credit card", cardDetails))
      await close("Second bank")
      // It was never used, so it is gone.
      await expect(app.saveAccount(open)).rejects.toMatchObject({ code: "conflict" })
    })

    it("is refused when another device has changed the account meanwhile", async () => {
      const [phone, laptop] = [await edit("Second bank"), await edit("Second bank")]
      await app.saveAccount({ ...phone, colour: "clay" })
      await expect(app.saveAccount({ ...laptop, name: "Old bank" })).rejects.toMatchObject({
        code: "conflict",
      })
      expect(await app.account("Second bank")).toMatchObject({ colour: "clay" })
    })
  })

  describe("the payment of a loan", () => {
    const payments = async () =>
      (await app.rows("items"))
        .sort((a, b) => a.startsOn.localeCompare(b.startsOn))
        .map(
          ({ amount, startsOn, endsOn }) => `${String(amount / 100)} ${startsOn} ${String(endsOn)}`,
        )

    beforeEach(async () => {
      await app.saveAccount(newAccount("Bike loan", "Loan", loanDetails, 60_000_00))
    })
    const change = async (details: AccountInput["details"]) => {
      const form = await edit("Bike loan")
      await app.saveAccount({ ...form, details: { ...form.details, ...details } })
    }

    it("ends and starts anew from its next day, in the same series", async () => {
      app.clock.today = "2027-02-10"
      await change({ payment: 3_000_00 })
      expect(await payments()).toEqual(["2000 2027-01-05 2027-03-04", "3000 2027-03-05 null"])
      const [one, two] = await app.rows("items")
      expect(one?.seriesId).toBe(two?.seriesId)
      expect(await app.account("Bike loan")).toMatchObject({ payment: { amount: 3_000_00 } })
    })

    it("that has not gone out yet waits for a person with its new terms too", async () => {
      app.clock.today = "2027-01-10"
      await app.assumeBills()
      const [item] = await app.rows("items")
      if (item === undefined) throw new Error("no payment")
      await app.settle({ itemId: item.id, date: "2027-02-05", result: "paid" })
      const early = (await app.rows("transactions")).find(({ date }) => date === "2027-01-10")
      if (early === undefined) throw new Error("not paid")
      await app.removeEntry({ id: early.id, version: early.version, bill: "reopened" })
      await change({ payment: 3_000_00 })
      app.clock.today = "2027-02-06"
      expect(await app.assumeBills()).toEqual({ settled: 0 })
    })

    describe("that was made before its day", () => {
      /** Pays the first date of the loan that is open, some days early. */
      const payEarly = async (date: DateKey) => {
        const [item] = (await app.rows("items")).filter(({ status }) => status === "active")
        if (item === undefined) throw new Error("no payment")
        await app.settle({ itemId: item.id, date, result: "paid" })
        const today = app.clock.today
        const [entry] = (await app.rows("transactions")).filter((one) => one.date === today)
        if (entry === undefined) throw new Error("not paid")
        return { id: entry.id, version: entry.version }
      }

      it("is not made again when the terms change", async () => {
        app.clock.today = "2027-01-10"
        await app.assumeBills()
        app.clock.today = "2027-02-02"
        await payEarly("2027-02-05")
        await change({ payment: 3_000_00 })
        expect(await payments()).toEqual(["2000 2027-01-05 2027-03-04", "3000 2027-03-05 null"])
        await change({ paymentDay: 20 })
        expect(await payments()).toEqual(["2000 2027-01-05 2027-03-04", "3000 2027-03-20 null"])
      })

      it("is not made again when it was the first and its day changes", async () => {
        app.clock.today = "2027-01-02"
        await payEarly("2027-01-05")
        await change({ paymentDay: 20 })
        expect(await payments()).toEqual(["2000 2027-01-05 2027-02-04", "2000 2027-02-20 null"])
      })

      it("comes on an earlier day too once it has not gone out", async () => {
        app.clock.today = "2027-01-02"
        await app.removeEntry({ ...(await payEarly("2027-01-05")), bill: "reopened" })
        await change({ paymentDay: 4 })
        app.clock.today = "2027-01-05"
        expect(await app.assumeBills()).toEqual({ settled: 1 })
        expect((await app.rows("transactions")).map(({ date }) => date)).toEqual(["2027-01-04"])
      })
    })

    it("happens once in the month in which its day changes", async () => {
      app.clock.today = "2027-02-10"
      await change({ paymentDay: 20 })
      // February was paid on the 5th.
      expect(await payments()).toEqual(["2000 2027-01-05 2027-03-04", "2000 2027-03-20 null"])
    })

    it("goes to the month after when its new day has passed", async () => {
      app.clock.today = "2027-02-03"
      await change({ paymentDay: 1 })
      expect(await payments()).toEqual(["2000 2027-01-05 2027-02-04", "2000 2027-03-01 null"])
    })

    it("keeps to its next date when it changes again before that", async () => {
      app.clock.today = "2027-02-10"
      await change({ paymentDay: 20 })
      await change({ payment: 3_000_00 })
      expect(await payments()).toEqual(["2000 2027-01-05 2027-03-04", "3000 2027-03-20 null"])
      await change({ paymentDay: 12 })
      expect(await payments()).toEqual(["2000 2027-01-05 2027-03-04", "3000 2027-03-12 null"])
      // Now it is before the day on which the old one would have come.
      await change({ paymentDay: 1 })
      expect(await payments()).toEqual(["2000 2027-01-05 2027-02-28", "3000 2027-03-01 null"])
    })

    it("ends before the new one when that comes earlier in the month", async () => {
      app.clock.today = "2027-02-10"
      await change({ paymentDay: 1 })
      expect(await payments()).toEqual(["2000 2027-01-05 2027-02-28", "2000 2027-03-01 null"])
    })

    it("has its old day again when a change is taken back by hand", async () => {
      app.clock.today = "2027-02-03"
      await change({ paymentDay: 1 })
      await change({ paymentDay: 5 })
      expect(await payments()).toEqual(["2000 2027-01-05 2027-02-04", "2000 2027-02-05 null"])
    })

    it("changes nothing about the interest that was added already", async () => {
      app.clock.today = "2027-02-10"
      const owed = async () => (await app.account("Bike loan")).balance
      // 60,000 × 0.12 × 11 / 365 = 216.99, then 60,216.99 × 0.01 = 602.17
      expect(await owed()).toBe(-60_819_16)
      await change({ paymentDay: 20 })
      expect(await owed()).toBe(-60_819_16)
      app.clock.today = "2027-03-04"
      expect(await owed()).toBe(-60_819_16)
      // 60,819.16 × 0.01 = 608.19 on 5 March, the old day
      app.clock.today = "2027-03-19"
      expect(await owed()).toBe(-61_427_35)
      // 61,427.35 × 0.12 × 15 / 365 = 302.93, from 5 March to 20 March
      app.clock.today = "2027-03-20"
      expect(await owed()).toBe(-61_730_28)
    })

    it("adds nothing for a day that has passed when the next payment moves behind it", async () => {
      app.clock.today = "2027-02-10"
      await change({ paymentDay: 20 })
      app.clock.today = "2027-03-10"
      // 608.19 came on 5 March, the old day.
      expect(await app.account("Bike loan")).toMatchObject({ balance: -61_427_35 })
      await change({ paymentDay: 7 })
      expect(await payments()).toEqual(["2000 2027-01-05 2027-03-04", "2000 2027-04-07 null"])
      expect(await app.account("Bike loan")).toMatchObject({ balance: -61_427_35 })
      // 61,427.35 × 0.01 = 614.27 on 5 April, then 62,041.62 × 0.12 × 2 / 365 = 40.79
      app.clock.today = "2027-04-07"
      expect(await app.account("Bike loan")).toMatchObject({ balance: -62_082_41 })
    })

    it("has a new rate from its next day on", async () => {
      app.clock.today = "2027-02-10"
      await change({ rateBps: 2400 })
      expect(await app.account("Bike loan")).toMatchObject({
        balance: -60_819_16,
        loan: { rateBps: 2400, paymentDay: 5 },
      })
      // 60,819.16 × 0.02 = 1,216.38
      app.clock.today = "2027-03-05"
      expect(await app.account("Bike loan")).toMatchObject({ balance: -62_035_54 })
    })

    it("is only corrected while it has never happened", async () => {
      await change({ payment: 2_500_00, paymentDay: 28 })
      expect(await payments()).toEqual(["2500 2026-12-28 null"])
    })

    it("stays as it is when something else changes, but for its name", async () => {
      app.clock.today = "2027-02-10"
      await app.saveAccount(await edit("Bike loan", { name: "Scooter loan" }))
      expect(await payments()).toEqual(["2000 2027-01-05 null"])
      expect(await app.rows("items")).toMatchObject([{ name: "Scooter loan" }])
    })
  })

  describe("closing", () => {
    const stopsOf = async (name: string) => (await app.account(name)).stops.map(({ kind }) => kind)

    it.each([
      ["nothing on it", {}, 0],
      ["a bill that was out", { billed: 10_00 }, 10_00],
    ])("deletes a card with %s whose days were only put right", async (_, billed, owed) => {
      await app.saveAccount(newAccount("Card", "Credit card", { ...cardDetails, ...billed }, owed))
      for (const statementDay of [12, 13]) {
        const { details } = await edit("Card")
        await app.saveAccount(
          await edit("Card", { details: { ...details, statementDay, dueDay: 27 } }),
        )
      }
      const { paidFromId } = cardDetails
      expect(await close("Card")).toMatchObject({ deleted: true })
      expect(await app.rows("cardStatements")).toEqual([])
      const payer = (await app.lists()).accounts.find(({ id }) => id === paidFromId)
      expect(payer).toMatchObject({ used: false })
    })

    it("deletes a card and its first payer after changes in different months", async () => {
      await app.saveAccount(newAccount("Card", "Credit card", cardDetails))
      for (const [day, statementDay] of [
        ["2026-12-25", 12],
        ["2027-01-13", 13],
        ["2027-03-14", 14],
      ] as const) {
        app.clock.today = day
        const { details } = await edit("Card")
        const paidFromId = idOf("Second bank")
        await app.saveAccount(
          await edit("Card", { details: { ...details, statementDay, paidFromId } }),
        )
      }
      // The card goes on without the one that paid it first.
      await app.saveAccount(newAccount("Cash", "Cash"))
      const gone = await close("Main bank", idOf("Second bank"))
      expect(gone).toMatchObject({ deleted: true })
      const rows = await app.rows("cardStatements")
      expect(rows.length).toBeGreaterThan(2)
      expect(rows.some(({ paidFromId }) => paidFromId === idOf("Main bank"))).toBe(false)
      await app.undo(gone)
      expect(await app.rows("cardStatements")).toContainEqual(
        expect.objectContaining({ paidFromId: idOf("Main bank") }),
      )
      expect(await close("Card")).toMatchObject({ deleted: true })
      expect(await app.rows("cardStatements")).toEqual([])
    })

    it("closes a card whose bill is over, though nothing took it as paid yet", async () => {
      await app.saveAccount(
        newAccount("Card", "Credit card", { ...cardDetails, billed: 300_00 }, 300_00),
      )
      app.clock.today = "2027-01-31"
      const before = await app.account("Main bank")
      expect(await app.account("Card")).toMatchObject({ balance: 0, used: true })
      expect(await close("Card")).toMatchObject({ deleted: false })
      await app.assumeBills()
      expect((await app.account("Main bank")).balance).toBe(before.balance)
      expect(await app.rows("transactions")).toMatchObject([{ assumed: true, amount: 300_00 }])
    })

    it("deletes an account that was never used, with its first check", async () => {
      await app.saveAccount(newAccount("Joint account", "Bank account", {}, 700_00))
      const gone = await close("Joint account")
      expect(gone).toMatchObject({ deleted: true })
      expect(await app.rows("accounts")).toHaveLength(2)
      expect(await app.rows("balanceChecks")).toHaveLength(2)
      await app.undo(gone)
      expect(await app.account("Joint account")).toMatchObject({ balance: 700_00, closed: false })
    })

    it.each([
      ["Credit card", { ...cardDetails, billed: 10_00 }],
      ["Loan", loanDetails],
    ])("deletes a new %s with all that came with it", async (type, details) => {
      await app.saveAccount(newAccount("Owed", type, details, 50_00))
      expect(await close("Owed")).toMatchObject({ deleted: true })
      expect((await app.lists()).accounts).toHaveLength(2)
      expect(await app.rows("cardStatements")).toEqual([])
      expect(await app.rows("items")).toEqual([])
    })

    it("closes one that was used, and brings it back", async () => {
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), accountRow("Old bank")],
        balanceChecks: [
          checkRow("Main bank", 0),
          checkRow("Old bank", 9_00, { date: "2026-11-01" }),
          checkRow("Old bank", 0),
        ],
      })
      expect(await close("Old bank")).toMatchObject({ deleted: false })
      const closed = await app.account("Old bank")
      expect(closed).toMatchObject({ closed: true, stops: [] })
      expect(await app.closeAccount({ ...closed, insteadId: null })).toMatchObject({
        changeId: null,
      })

      await app.reopenAccount(closed)
      expect(await app.account("Old bank")).toMatchObject({ closed: false })
    })

    it.each([
      ["leaves it", { accountId: idOf("Old bank") }],
      ["reaches it", { kind: "move", toAccountId: idOf("Old bank") }],
    ] as const)("closes one that only an entry %s, and deletes nothing", async (_what, change) => {
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), accountRow("Old bank")],
        balanceChecks: [checkRow("Main bank", 0), checkRow("Old bank", 0)],
        // Before the check, so it changes no balance, and it is still part of the past.
        transactions: [entryRow("Long ago", { ...change, date: "2026-11-01" })],
      })
      expect(await app.account("Old bank")).toMatchObject({ used: true, balance: 0, stops: [] })
      expect(await close("Old bank")).toMatchObject({ deleted: false })
      expect(await app.account("Old bank")).toMatchObject({ closed: true })
      expect(await app.rows("transactions")).toHaveLength(1)
    })

    it("names everything that is in the way, and refuses with the first of it", async () => {
      await app.saveAccount(newAccount("Everyday card", "Credit card", cardDetails))
      await app.saveAccount(newAccount("Bike loan", "Loan", loanDetails, 1_00))
      expect((await app.account("Main bank")).stops).toEqual([
        { kind: "not-zero", amount: 5_000_00, owes: false },
        { kind: "pays", accountId: expect.any(String) as string, accountName: "Everyday card" },
        { kind: "pays", accountId: expect.any(String) as string, accountName: "Bike loan" },
        { kind: "usual-account" },
        { kind: "income-account" },
      ])
      const { id, version } = await app.account("Main bank")
      const insteadId = idOf("Second bank")
      expect(await refusal(app.closeAccount({ id, version, insteadId }))).toBe(
        "It still shows an amount. Move that first, or check the amount to set it to zero.",
      )
    })

    it("is stopped by a bill that is still to come, and not by one that has ended", async () => {
      const start = (change: Parameters<typeof itemRow>[1]) =>
        open({
          accountTypes: startTypes,
          accounts: [accountRow("Main bank"), accountRow("Second bank")],
          balanceChecks: [checkRow("Main bank", 0), checkRow("Second bank", 0)],
          items: [itemRow("Rent", { startsOn: "2026-12-05", ...change })],
          settlements: [settlementRow("Rent", "2026-12-05", { result: "skipped" })],
        })
      app = await start({})
      expect((await app.account("Main bank")).stops).toEqual([{ kind: "open-item", name: "Rent" }])
      app = await start({
        entryKind: "move",
        label: "move",
        accountId: idOf("Second bank"),
        toAccountId: idOf("Main bank"),
      })
      expect(await stopsOf("Main bank")).toEqual(["open-item"])
      for (const over of [{ endsOn: "2026-12-24" }, { status: "ended" }] as const) {
        app = await start(over)
        expect(await stopsOf("Main bank")).toEqual([])
        // The entries of the bill still point at it.
        expect(await close("Main bank")).toMatchObject({ deleted: false })
      }
    })

    it("takes another account for what was usually paid with this one", async () => {
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), accountRow("Second bank"), cardRow("Card")],
        balanceChecks: ["Main bank", "Second bank", "Card"].map((name) => checkRow(name, 0)),
        settings: [
          settingsRow({ payAccountId: idOf("Second bank"), incomeAccountId: idOf("Second bank") }),
        ],
      })
      expect(await refusal(close("Second bank"))).toBe(
        "You usually pay with it. Choose another one for that.",
      )
      for (const wrong of ["Second bank", "Card", "Nowhere"]) {
        expect(await refusal(close("Second bank", idOf(wrong)))).toBe(
          "Choose another account that you can spend from.",
        )
      }
      const closed = await close("Second bank", idOf("Main bank"))
      const main = { payAccountId: idOf("Main bank"), incomeAccountId: idOf("Main bank") }
      expect(await app.lists()).toMatchObject(main)
      await app.undo(closed)
      expect(await app.lists()).toMatchObject({ payAccountId: idOf("Second bank") })
    })

    it("keeps the last account that can be spent from", async () => {
      await close("Second bank")
      await app.saveAccount(newAccount("Savings", "Savings"))
      app = await open({
        accountTypes: startTypes,
        accounts: [
          accountRow("Main bank"),
          accountRow("Savings", { typeId: typeOf("Savings").id }),
        ],
        balanceChecks: [checkRow("Main bank", 0), checkRow("Savings", 0)],
      })
      expect(await stopsOf("Main bank")).toEqual(["last-spendable"])
      expect(await refusal(close("Main bank"))).toBe(
        "It is the only account you can spend from. Add another one first.",
      )
    })

    it("ends the payment of a loan, and starts it again when the loan comes back", async () => {
      const loan = accountRow("Bike loan", { typeId: typeOf("Loan").id })
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), loan],
        balanceChecks: [
          checkRow("Main bank", 0),
          checkRow("Bike loan", -9_00, { date: "2026-11-01" }),
          checkRow("Bike loan", 0),
        ],
        items: [itemRow("Bike loan", { entryKind: "move", label: "loan", toAccountId: loan.id })],
      })
      await close("Bike loan")
      expect(await app.rows("items")).toMatchObject([{ status: "ended", endsOn: "2026-12-25" }])
      expect(await stopsOf("Main bank")).not.toContain("pays")

      await app.reopenAccount(await app.account("Bike loan"))
      const items = await app.rows("items")
      expect(items.filter(({ status }) => status === "active")).toMatchObject([
        { startsOn: "2027-01-05", endsOn: null, amount: 500_00, seriesId: idOf("Bike loan") },
      ])
      expect(await stopsOf("Main bank")).toContain("pays")
    })
  })

  describe("a loan that was closed", () => {
    const loan = accountRow("Bike loan", { typeId: typeOf("Loan").id })
    const payment = { entryKind: "move", label: "loan", toAccountId: loan.id } as const
    const items = async () =>
      (await app.rows("items"))
        .sort((a, b) => a.startsOn.localeCompare(b.startsOn))
        .map(({ amount, startsOn, endsOn, status }) => [amount, startsOn, endsOn, status])

    /** At noon of a day. */
    const on = (day: DateKey) => {
      app.clock.today = day
      app.clock.now = Date.parse(`${day}T06:30:00Z`)
    }
    const move = (from: string, to: string, amount: number) =>
      app.saveEntry({
        ...{ id: newId(), version: 0, kind: "move", accountId: idOf(from), toAccountId: idOf(to) },
        ...{ amount, date: app.clock.today, note: "", categoryId: null },
        ...{ beforeCheck: false, toBeforeCheck: false },
      })
    const withTerms = async (details: Partial<AccountInput["details"]>) => {
      const form = await edit("Bike loan")
      return app.saveAccount({ ...form, details: { ...form.details, ...details } })
    }
    /** What the loan holds now, and what it held at the end of each month before. */
    const held = async () => {
      const { balances } = await app.history({ months: 6 })
      const ends = balances.find(({ accountId }) => accountId === loan.id)?.ends
      return { now: (await app.account("Bike loan")).balance, ends }
    }

    const start = async (startsOn: "2026-10-05" | "2027-01-05") => {
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), loan],
        balanceChecks: [
          checkRow("Main bank", 0),
          checkRow("Bike loan", -9_00, { date: "2026-11-01" }),
          checkRow("Bike loan", 0),
        ],
        items: [itemRow("Bike loan", { ...payment, startsOn })],
      })
      await close("Bike loan")
    }

    it("keeps what it was paid with when its terms change, and comes back with new ones", async () => {
      await start("2026-10-05")
      const form = await edit("Bike loan")
      await app.saveAccount({ ...form, details: { ...form.details, payment: 700_00 } })
      await app.saveAccount(
        await edit("Bike loan", {
          details: { ...form.details, payment: 800_00, paymentDay: 9 },
        }),
      )
      expect(await app.account("Bike loan")).toMatchObject({
        payment: { amount: 800_00 },
        loan: { paymentDay: 9 },
      })
      const past = [500_00, "2026-10-05", "2026-12-25", "ended"]
      expect(await items()).toEqual([past, [800_00, "2027-01-09", "2026-12-25", "ended"]])
      await app.reopenAccount(await app.account("Bike loan"))
      expect(await items()).toEqual([past, [800_00, "2027-01-09", null, "active"]])
    })

    it("waits on the day of which somebody said so, once it is open again with its old day", async () => {
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), loan],
        balanceChecks: [checkRow("Main bank", 9_000_00), checkRow("Bike loan", -900_00)],
        items: [itemRow("Bike loan", { ...payment, startsOn: "2027-01-05" })],
      })
      on("2026-12-26")
      const paid = async (date: DateKey, amount: number) => {
        const entry = {
          ...{ id: newId(), version: 0, kind: "move" as const, amount, date: app.clock.today },
          ...{ accountId: idOf("Main bank"), toAccountId: loan.id, note: "", categoryId: null },
          ...{ beforeCheck: false, toBeforeCheck: false },
        }
        const itemId = (await app.rows("items")).at(-1)?.id ?? ""
        await app.settle({ itemId, date, result: "paid", entry })
        return entry
      }
      const early = await paid("2027-01-05", 500_00)
      await app.removeEntry({ id: early.id, version: 1, bill: "reopened" })
      await withTerms({ paymentDay: 28 })
      const all = await paid("2026-12-28", 900_00)
      await close("Bike loan")
      await withTerms({ paymentDay: 5 })
      await app.saveEntry({ ...all, version: 1, amount: 800_00 })
      const ahead = plannedUntil(await app.snapshot(), "2027-02-28")
      expect(ahead.map(({ due, waits }) => [due, waits])).toEqual([["2027-01-05", true]])
    })

    describe.each(["2027-01-05", "2027-02-05"] as const)(
      "whose payment of 5 February was made before that, since %s",
      (startsOn) => {
        let early: { changeId: string | null }
        /** The last ₹500 are paid three days early, and that closes it. */
        const clear = async (day: DateKey = "2027-02-02", rateBps: number | null = null) => {
          app = await open({
            accountTypes: startTypes,
            accounts: [accountRow("Main bank"), loan],
            balanceChecks: [
              checkRow("Main bank", 5_000_00, { date: "2027-02-01" }),
              checkRow("Bike loan", -500_00, { date: "2027-02-01" }),
            ],
            items: [itemRow("Bike loan", { ...payment, startsOn, rateBps })],
            settlements:
              startsOn === "2027-01-05"
                ? [settlementRow("Bike loan", "2027-01-05", { result: "skipped" })]
                : [],
          })
          app.clock.today = day
          early = await app.settle({
            ...{ itemId: idOf("Bike loan"), date: "2027-02-05", result: "paid" },
          })
          await close("Bike loan")
          const [paid] = await app.rows("transactions")
          if (paid === undefined) throw new Error("not paid")
          return { id: paid.id, version: paid.version }
        }
        const openUntil = async (day: DateKey) =>
          (await app.snapshot()).items.flatMap((state) =>
            openOccurrences(state, app.clock.today, day).map(({ due, reopened }) => [
              due,
              reopened,
            ]),
          )

        /** With what each payment takes, as the terms of the loan can change. */
        const opensWith = async (day: DateKey) =>
          (await app.snapshot()).items.flatMap((state) =>
            openOccurrences(state, app.clock.today, day).map(({ due }) => [due, state.item.amount]),
          )
        const change = async (details: AccountInput["details"]) => {
          const form = await edit("Bike loan")
          await app.saveAccount({ ...form, details: { ...form.details, ...details } })
        }

        it.each(["before", "after"] as const)(
          "keeps that it has not gone out when the terms changed %s it was closed",
          async (when) => {
            const paid = await clear()
            if (when === "before") {
              await app.reopenAccount(await app.account("Bike loan"))
              await change({ payment: 700_00 })
              await close("Bike loan")
            } else await change({ payment: 700_00 })
            await app.removeEntry({ ...paid, bill: "reopened" })
            expect((await opensWith("2027-03-05")).toSorted()).toEqual([
              ["2027-02-05", 500_00],
              ["2027-03-05", 700_00],
            ])
          },
        )

        it("does not happen twice in its month when its day changes while it is closed", async () => {
          await clear()
          await change({ paymentDay: 20 })
          await change({ paymentDay: 25 })
          await app.reopenAccount(await app.account("Bike loan"))
          expect(await openUntil("2027-03-25")).toEqual([["2027-03-25", false]])
        })

        it("does not pay it again when it comes back", async () => {
          await clear()
          await app.reopenAccount(await app.account("Bike loan"))
          expect(await openUntil("2027-03-05")).toEqual([["2027-03-05", false]])
        })

        it("keeps that it has not gone out, as that brings the loan back", async () => {
          const paid = await clear()
          const saved = await app.removeEntry({ ...paid, bill: "reopened" })
          expect(saved.reopened).toEqual(["Bike loan"])
          expect((await openUntil("2027-03-05")).toSorted()).toEqual([
            ["2027-02-05", true],
            ["2027-03-05", false],
          ])
        })

        it("keeps that it has not gone out when that is found out a month later", async () => {
          const paid = await clear()
          app.clock.today = "2027-03-10"
          await app.removeEntry({ ...paid, bill: "reopened" })
          expect((await openUntil("2027-04-05")).toSorted()).toEqual([
            ["2027-02-05", true],
            ["2027-04-05", false],
          ])
        })

        it.each([
          ["at once", "2027-02-02", null, 500_00],
          ["at once, with other terms", "2027-02-02", 700_00, 700_00],
          ["once its day is over", "2027-02-10", null, 500_00],
          ["once its day is over, with other terms", "2027-02-10", 700_00, 700_00],
        ] as const)("is open again when it had not gone out %s", async (_, day, terms, then) => {
          const paid = await clear()
          if (terms !== null) await change({ payment: terms })
          app.clock.today = day
          await app.removeEntry({ ...paid, bill: "reopened" })
          expect((await opensWith("2027-03-05")).toSorted()).toEqual([
            ["2027-02-05", 500_00],
            ["2027-03-05", then],
          ])
        })

        it("is open again when it has not gone out after somebody brought the loan back", async () => {
          const paid = await clear()
          await app.reopenAccount(await app.account("Bike loan"))
          await app.removeEntry({ ...paid, bill: "reopened" })
          expect((await opensWith("2027-03-05")).toSorted()).toEqual([
            ["2027-02-05", 500_00],
            ["2027-03-05", 500_00],
          ])
        })

        it("cannot be undone once the loan was closed", async () => {
          await clear()
          await expectTooLate(app, early)
        })

        it("is open again when it has not gone out on its own day, on which the loan was closed", async () => {
          const paid = await clear("2027-02-05")
          await app.removeEntry({ ...paid, bill: "reopened" })
          expect(await openUntil("2027-03-05")).toHaveLength(2)
        })

        it("is still open on that day when the loan was cleared in another way", async () => {
          const paid = await clear("2027-02-05")
          await app.removeEntry({ ...paid, bill: "reopened" })
          await app.saveEntry({
            ...{ id: idOf("Other way"), version: 0, kind: "move", accountId: idOf("Main bank") },
            ...{ toAccountId: idOf("Bike loan"), amount: 500_00, date: "2027-02-05", note: "" },
            ...{ categoryId: null, beforeCheck: false, toBeforeCheck: false },
            notFor: [idOf("Bike loan")],
          })
          await close("Bike loan")
          await app.removeEntry({ id: idOf("Other way"), version: 1 })
          expect(await openUntil("2027-03-05")).toHaveLength(2)
        })

        it("says what it owes as it is read after that, with interest", async () => {
          const paid = await clear("2027-02-02", 1_200)
          app.clock.today = "2027-04-10"
          const saved = await app.removeEntry({ ...paid, bill: "reopened" })
          const { id, balance } = await app.account("Bike loan")
          expect(saved.reopened).toEqual(["Bike loan"])
          expect(saved.balances).toContainEqual({ accountId: id, balance })
        })

        it("does not open what was paid when it comes back after a year", async () => {
          await clear()
          app.clock.today = "2028-02-10"
          await app.reopenAccount(await app.account("Bike loan"))
          expect(await openUntil("2028-03-05")).toEqual([["2028-03-05", false]])
        })

        it("goes on after it when it comes back later, also with other terms", async () => {
          await clear()
          const form = await edit("Bike loan")
          await app.saveAccount({ ...form, details: { ...form.details, payment: 700_00 } })
          await app.reopenAccount(await app.account("Bike loan"))
          expect(await openUntil("2027-03-05")).toEqual([["2027-03-05", false]])
        })

        it("leaves out the days that passed while it was closed", async () => {
          await clear()
          app.clock.today = "2027-03-10"
          await app.reopenAccount(await app.account("Bike loan"))
          expect(await openUntil("2027-04-05")).toEqual([["2027-04-05", false]])
        })
      },
    )

    it.each(["closed and shown again", "without a payment, which starts again"])(
      "was %s, and charges what it gives after a year for its own days",
      async (way) => {
        const isClosed = way.startsWith("closed")
        app = await open({
          accountTypes: startTypes,
          accounts: [accountRow("Main bank"), loan],
          balanceChecks: [
            checkRow("Main bank", 20_000_00, { date: "2027-02-01" }),
            checkRow("Bike loan", 0, { date: "2027-02-05" }),
          ],
          items: [
            itemRow("Bike loan", {
              ...{ ...payment, startsOn: "2027-01-05", rateBps: 1_200, amount: 500_00 },
              ...(!isClosed && { status: "ended", endsOn: "2027-02-05" }),
            }),
          ],
          settlements: (["2027-01-05", "2027-02-05"] as const).map((date) =>
            settlementRow("Bike loan", date, { result: "skipped" }),
          ),
        })
        on("2027-02-05")
        if (isClosed) await close("Bike loan")
        on("2028-02-05")
        if (isClosed) await app.reopenAccount(await app.account("Bike loan"))
        await move("Bike loan", "Main bank", 400_00)
        if (!isClosed) {
          await withTerms({ payment: 500_00 })
        }
        expect(await app.account("Bike loan")).toMatchObject({ balance: -400_00 })
        // 400 × 0.01 from 5 February to 5 March. It is in what is planned, owed and then stored.
        const snapshot = await app.snapshot()
        expect(plannedUntil(snapshot, "2028-03-05")).toMatchObject([
          { on: "2028-03-05", amount: 404_00 },
        ])
        expect(debtOf(snapshot).loans[0]?.alone).toMatchObject({
          ...{ ends: "on", date: "2028-03-05", interest: 4_00 },
        })
        on("2028-03-05")
        expect(await app.account("Bike loan")).toMatchObject({ balance: -404_00 })
        on("2028-03-06")
        await app.assumeBills()
        expect(await app.account("Bike loan")).toMatchObject({ balance: 0 })
        expect(await app.account("Main bank")).toMatchObject({ balance: 20_000_00 - 4_00 })
      },
    )

    it("keeps what it held when it gets another payment day, and then another rate", async () => {
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), loan],
        balanceChecks: [
          checkRow("Main bank", 20_000_00, { date: "2027-01-05" }),
          checkRow("Bike loan", -1_00_000_00, { date: "2027-01-05" }),
        ],
        items: [itemRow("Bike loan", { ...payment, startsOn: "2027-01-05", rateBps: 1_200 })],
        settlements: [settlementRow("Bike loan", "2027-01-05", { result: "skipped" })],
      })
      on("2027-01-10")
      await move("Main bank", "Bike loan", 1_000_00)
      on("2027-02-02")
      const before = await held()
      expect(before.now).toBe(-99_000_00)
      // At the end of January, and now.
      expect(before.ends?.slice(-2)).toEqual([-99_000_00, -99_000_00])
      for (const details of [{ paymentDay: 20 }, { rateBps: 2_400 }]) {
        const saved = await withTerms(details)
        expect(await held()).toEqual(before)
        await app.undo(saved)
        expect(await held()).toEqual(before)
        await withTerms(details)
        expect(await held()).toEqual(before)
      }
      // 990.00 by the old day, then 99,990 × 0.24 × 15 / 365 = 986.20
      on("2027-02-20")
      expect(await held()).toMatchObject({ now: -1_00_976_20 })
    })

    it("keeps the interest of months without a payment when one starts again", async () => {
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), loan],
        balanceChecks: [
          checkRow("Main bank", 20_000_00, { date: "2027-01-05" }),
          checkRow("Bike loan", -1_000_00, { date: "2027-01-05" }),
        ],
        items: [
          itemRow("Bike loan", {
            ...{ ...payment, startsOn: "2027-01-05", rateBps: 1_200 },
            ...{ status: "ended", endsOn: "2027-01-05" },
          }),
        ],
        settlements: [settlementRow("Bike loan", "2027-01-05", { result: "skipped" })],
      })
      on("2027-06-10")
      const before = await held()
      // 1,010.00, 1,020.10, 1,030.30, 1,040.60 and 1,051.01 on 5 June
      expect(before.now).toBe(-1_051_01)
      await withTerms({ payment: 300_00, rateBps: 2_400 })
      expect(await held()).toEqual(before)
      // 1,051.01 × 0.02 = 21.02
      on("2027-07-05")
      expect(await held()).toMatchObject({ now: -1_072_03 })
    })

    it("keeps what it held by terms whose payment ended before its first day", async () => {
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), loan],
        balanceChecks: [
          checkRow("Main bank", 20_000_00, { date: "2027-01-05" }),
          checkRow("Bike loan", -1_000_00, { date: "2027-01-05" }),
        ],
        items: [itemRow("Bike loan", { ...payment, startsOn: "2027-01-05", rateBps: 1_200 })],
        settlements: [settlementRow("Bike loan", "2027-01-05", { result: "skipped" })],
      })
      on("2027-01-10")
      await withTerms({ rateBps: 2_400, paymentDay: 20 })
      on("2027-02-10")
      await move("Main bank", "Bike loan", 1_010_00)
      await app.endLoanPayment({ loanId: loan.id, amount: 500_00, to: null })
      on("2027-03-01")
      await move("Bike loan", "Main bank", 1_000_00)
      on("2027-03-25")
      const before = await held()
      // The terms hold from 20 February on, though nothing is paid. 1,000 × 0.02 on 20 March
      expect(before.now).toBe(-1_020_00)
      const saved = await withTerms({ rateBps: 1_200, paymentDay: 5 })
      expect(await held()).toEqual(before)
      await app.undo(saved)
      expect(await held()).toEqual(before)
    })

    it("counts what it gave the same when somebody confirms it a day later", async () => {
      const transfer = (name: string, to: string, amount: number, startsOn: DateKey) =>
        itemRow(name, {
          ...{ entryKind: "move", label: "move", accountId: loan.id, toAccountId: idOf(to) },
          ...{ amount, startsOn, rule: { repeats: "once" }, categoryId: null },
        })
      const rule = (day: number) => ({ repeats: "month", every: 1, day }) as const
      app = await open({
        accountTypes: startTypes,
        accounts: [
          accountRow("Main bank"),
          accountRow("Savings", { position: 1, typeId: typeOf("Savings").id }),
          { ...loan, position: 2 },
        ],
        balanceChecks: [
          checkRow("Main bank", 50_000_00, { date: "2027-02-01" }),
          checkRow("Savings", 0, { date: "2027-02-01" }),
          checkRow("Bike loan", 0, { date: "2027-02-01" }),
        ],
        items: [
          itemRow("Old payment", {
            ...{ ...payment, seriesId: loan.id, startsOn: "2027-01-01", rule: rule(1) },
            ...{ rateBps: 1_200, status: "ended", endsOn: "2027-01-31" },
          }),
          itemRow("Bike loan", {
            ...{ ...payment, startsOn: "2027-03-05", rule: rule(5) },
            ...{ rateBps: 1_200, amount: 50_000_00 },
          }),
          transfer("To the bank", "Main bank", 100_00, "2027-02-04"),
          transfer("To savings", "Savings", 30_000_00, "2027-02-18"),
        ],
      })
      on("2027-02-05")
      const said = async () => {
        const snapshot = await app.snapshot()
        const next = plannedUntil(snapshot, "2027-03-05").at(-1)
        const mainIncome = { payday: "2027-03-20", late: null } as const
        return { pays: next?.amount, safe: safeToSpend({ ...snapshot, mainIncome }).raw }
      }
      const before = await said()
      // 30,100 × 0.01 = 301.00 on 1 March, then 30,401 × 0.12 × 4 / 365 = 39.98
      expect(before.pays).toBe(30_440_98)
      await app.settle({
        ...{ itemId: idOf("To the bank"), date: "2027-02-04", result: "paid" },
        entry: {
          ...{ id: newId(), version: 0, kind: "move", accountId: loan.id, categoryId: null },
          ...{ toAccountId: idOf("Main bank"), amount: 100_00, date: "2027-02-05", note: "" },
          ...{ beforeCheck: false, toBeforeCheck: false },
        },
      })
      expect(await said()).toEqual({ ...before, safe: before.safe + 100_00 })
    })

    describe("whose payment was stopped, and starts again on a later day of that month", () => {
      const nextDay = async () => debtOf(await app.snapshot()).loans[0]?.state?.nextPayment
      const skipped = {
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), loan],
        items: [itemRow("Bike loan", { ...payment, startsOn: "2027-01-05", rateBps: 1_200 })],
        settlements: [settlementRow("Bike loan", "2027-01-05", { result: "skipped" })],
      } as const

      beforeEach(async () => {
        app = await open({
          ...skipped,
          balanceChecks: [
            checkRow("Main bank", 45_000_00, { date: "2027-01-05" }),
            checkRow("Bike loan", 0, { date: "2027-01-05" }),
          ],
        })
        on("2027-01-10")
        await app.endLoanPayment({ loanId: loan.id, amount: 500_00, to: null })
        on("2027-01-15")
        await move("Bike loan", "Main bank", 3_000_00)
        await withTerms({ paymentDay: 20 })
        expect(await nextDay()).toBe("2027-01-20")
      })

      it.each([
        ["another amount", [{ payment: 700_00 }], "2027-01-20"],
        ["another rate", [{ rateBps: 2_400 }], "2027-01-20"],
        ["a later day", [{ paymentDay: 25 }], "2027-01-25"],
        ["an earlier day", [{ paymentDay: 18 }], "2027-01-18"],
        ["a day that is over by then", [{ paymentDay: 12 }], "2027-02-12"],
        ["a later day, and its own again", [{ paymentDay: 25 }, { paymentDay: 20 }], "2027-01-20"],
      ] as const)("keeps its month with %s", async (_, changes, first) => {
        for (const details of changes) await withTerms(details)
        expect(await nextDay()).toBe(first)
      })

      it("starts on the day that Plan says, with more each month", async () => {
        const safe = (snapshot: MoneySnapshot) =>
          safeToSpend({ ...snapshot, mainIncome: { payday: "2027-02-10", late: null } }).raw
        const snapshot = await app.snapshot()
        const plan = planFor(debtOf(snapshot), 1_000_00)
        if (plan === null) throw new Error("nothing to plan")
        expect(plan).toMatchObject({ was: 500_00, now: 1_500_00, from: "2027-01-20" })
        const shown = safe(raised(snapshot, { loanId: loan.id, amount: plan.now }))
        const { was, now, from, payerId } = plan
        await app.saveLoanPlan({ loanId: loan.id, was, now, from, payerId })
        expect(await nextDay()).toBe("2027-01-20")
        expect(safe(await app.snapshot())).toBe(shown)
      })

      it.each([
        ["as it was", {}, "2027-01-20"],
        ["with another amount", { payment: 700_00 }, "2027-01-20"],
        ["with another day", { paymentDay: 25 }, "2027-01-25"],
      ] as const)(
        "keeps its month when it is closed before and comes back %s",
        async (_, details, first) => {
          await move("Main bank", "Bike loan", 3_000_00)
          await close("Bike loan")
          if (Object.keys(details).length > 0) await withTerms(details)
          await app.reopenAccount(await app.account("Bike loan"))
          expect((await items()).at(-1)).toEqual([expect.any(Number), first, null, "active"])
        },
      )

      it("does not come twice in a month that was settled, when nobody stopped it", async () => {
        app = await open({
          ...skipped,
          balanceChecks: [
            checkRow("Main bank", 45_000_00, { date: "2027-01-05" }),
            checkRow("Bike loan", -3_000_00, { date: "2027-01-05" }),
          ],
        })
        on("2027-01-10")
        for (const [details, first] of [
          [{ paymentDay: 20 }, "2027-02-20"],
          [{ payment: 700_00 }, "2027-02-20"],
          [{ paymentDay: 25 }, "2027-02-25"],
          [{ paymentDay: 5 }, "2027-02-05"],
          [{ paymentDay: 20 }, "2027-02-20"],
        ] as const) {
          await withTerms(details)
          expect(await nextDay()).toBe(first)
        }
      })
    })

    describe("whose payment got new terms before it began, and was stopped", () => {
      it.each(["before it was stopped", "while it was stopped"] as const)(
        "starts again on the next day that is chosen, with new terms %s",
        async (when) => {
          app = await open({
            accountTypes: startTypes,
            accounts: [accountRow("Main bank"), loan],
            balanceChecks: [
              checkRow("Main bank", 45_000_00, { date: "2027-01-05" }),
              checkRow("Bike loan", -1_000_00, { date: "2027-01-05" }),
            ],
            items: [itemRow("Bike loan", { ...payment, startsOn: "2027-01-05", rateBps: 0 })],
            settlements: [settlementRow("Bike loan", "2027-01-05", { result: "skipped" })],
          })
          const isBefore = when === "before it was stopped"
          on("2027-01-08")
          if (isBefore) await withTerms({ payment: 700_00 })
          on("2027-01-10")
          await move("Main bank", "Bike loan", 1_000_00)
          const amount = isBefore ? 700_00 : 500_00
          await app.endLoanPayment({ loanId: loan.id, amount, to: null })
          if (!isBefore) await withTerms({ payment: 700_00 })
          on("2027-01-15")
          await move("Bike loan", "Main bank", 3_000_00)
          await withTerms({ paymentDay: 20 })
          expect(await items()).toEqual([
            [500_00, "2027-01-05", "2027-01-10", "ended"],
            [700_00, "2027-01-20", null, "active"],
          ])
        },
      )
    })

    it("keeps a day that waits when it gets new terms while it is closed", async () => {
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), loan],
        balanceChecks: [
          checkRow("Main bank", 45_000_00, { date: "2026-12-20" }),
          checkRow("Bike loan", 0, { date: "2026-12-20" }),
        ],
        transactions: [entryRow("Long ago", { accountId: loan.id, date: "2026-11-02" })],
        items: [itemRow("Bike loan", { ...payment, startsOn: "2027-01-05", rateBps: 0 })],
        settlements: [settlementRow("Bike loan", "2027-01-05", { result: "reopened" })],
      })
      on("2026-12-27")
      await close("Bike loan")
      await withTerms({ payment: 700_00 })
      await app.reopenAccount(await app.account("Bike loan"))
      await move("Bike loan", "Main bank", 3_000_00)
      const ahead = plannedUntil(await app.snapshot(), "2027-03-10")
      expect(ahead.map(({ due, amount }) => [due, amount])).toEqual([
        ["2027-01-05", 500_00],
        ["2027-02-05", 700_00],
        ["2027-03-05", 700_00],
      ])
    })

    it("starts again as it is chosen, also when a day that waited is no day of it any more", async () => {
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), loan],
        balanceChecks: [
          checkRow("Main bank", 45_000_00, { date: "2027-01-05" }),
          checkRow("Bike loan", -1_000_00, { date: "2027-01-05" }),
        ],
        items: [itemRow("Bike loan", { ...payment, startsOn: "2027-02-05", rateBps: 0 })],
        // It was paid ahead, and then that had not gone out.
        settlements: [settlementRow("Bike loan", "2027-02-05", { result: "reopened" })],
      })
      on("2027-01-10")
      await withTerms({ paymentDay: 20 })
      expect(await items()).toEqual([[500_00, "2027-01-20", null, "active"]])
      await move("Main bank", "Bike loan", 1_000_00)
      await app.endLoanPayment({ loanId: loan.id, amount: 500_00, to: null })
      on("2027-01-11")
      await move("Bike loan", "Main bank", 3_000_00)
      await withTerms({ payment: 700_00, paymentDay: 25 })
      const ahead = plannedUntil(await app.snapshot(), "2027-03-01")
      expect(ahead.map(({ due, amount }) => [due, amount])).toEqual([
        ["2027-01-25", 700_00],
        ["2027-02-25", 700_00],
      ])
    })

    it("leaves out no month for a day that waited and is no day of it any more", async () => {
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), loan],
        balanceChecks: [
          checkRow("Main bank", 45_000_00, { date: "2027-01-27" }),
          checkRow("Bike loan", -3_000_00, { date: "2027-01-27" }),
        ],
        items: [itemRow("Bike loan", { ...payment, startsOn: "2027-02-03", rateBps: 0 })],
        // It was paid ahead, and then that had not gone out.
        settlements: [settlementRow("Bike loan", "2027-02-03", { result: "reopened" })],
      })
      on("2027-01-27")
      await withTerms({ paymentDay: 28 })
      on("2027-01-29")
      await app.assumeBills()
      const payerId = idOf("Main bank")
      const from = "2027-02-28"
      await app.saveLoanPlan({ loanId: loan.id, was: 500_00, now: 1_500_00, from, payerId })
      await withTerms({ paymentDay: 2 })
      const ahead = plannedUntil(await app.snapshot(), "2027-03-01")
      expect(ahead.map(({ due, amount }) => [due, amount])).toEqual([["2027-02-02", 1_500_00]])
      on("2027-02-04")
      await app.assumeBills()
      expect((await app.account("Bike loan")).balance).toBe(-1_000_00)
    })

    it("keeps that a day has not gone out yet, also once it had another day between", async () => {
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), loan],
        balanceChecks: [
          checkRow("Main bank", 45_000_00, { date: "2027-01-25" }),
          checkRow("Bike loan", -3_000_00, { date: "2027-01-25" }),
        ],
        items: [
          itemRow("Bike loan", {
            ...payment,
            ...{ startsOn: "2026-12-28", rateBps: 0 },
            rule: { repeats: "month", every: 1, day: 28 },
          }),
        ],
        settlements: [
          settlementRow("Bike loan", "2026-12-28", { result: "skipped" }),
          // It was paid ahead, and then that had not gone out.
          settlementRow("Bike loan", "2027-01-28", { result: "reopened" }),
        ],
      })
      on("2027-01-25")
      await withTerms({ paymentDay: 1 })
      await withTerms({ paymentDay: 28 })
      on("2027-01-29")
      expect(await app.assumeBills()).toEqual({ settled: 0 })
      const ahead = plannedUntil(await app.snapshot(), "2027-02-28")
      expect(ahead.map(({ due, waits }) => [due, waits])).toEqual([
        ["2027-01-28", true],
        ["2027-02-28", false],
      ])
      expect((await app.account("Bike loan")).balance).toBe(-3_000_00)
    })

    describe("that was paid off and whose payment was stopped, when that was wrong", () => {
      const car = accountRow("Car loan", { position: 3, typeId: typeOf("Loan").id })
      const bank = idOf("Main bank")
      const paidId = idOf("All of it")
      const typed = (amount: number, toAccountId = loan.id) => ({
        ...{ id: paidId, version: 0, kind: "move" as const, accountId: bank, toAccountId, amount },
        ...{ date: app.clock.today, note: "", categoryId: null },
        ...{ beforeCheck: false, toBeforeCheck: false },
      })
      const stop = (to: Parameters<MoneyApp["endLoanPayment"]>[0]["to"] = null) =>
        app.endLoanPayment({ loanId: loan.id, amount: 500_00, to })
      const seenOn = (amount: number, expected = 0) =>
        app.checkBalance({
          ...{ id: newId(), accountId: loan.id, date: app.clock.today, amount, expected },
          ...{ rows: [], missedWithdrawal: null },
        })
      const notOut = async (bill: "reopened" | "skipped" = "reopened") => {
        const row = (await app.rows("transactions")).find(({ id }) => id === paidId)
        const said = row?.itemId === null ? {} : { bill }
        return app.removeEntry({ id: paidId, version: row?.version ?? 0, ...said })
      }
      /** When it is gone by what Plan says, and what is safe until 10 February. */
      const said = (snapshot: MoneySnapshot) => ({
        gone: debtOf(snapshot).loans.map(({ name, alone }) => [name, alone]),
        safe: safeToSpend({ ...snapshot, mainIncome: { payday: "2027-02-10", late: null } }).raw,
      })
      const stopped = [500_00, "2027-01-05", "2027-01-05", "ended"]
      const waits = [500_00, "2027-01-05", "2027-01-05", "active"]
      const goesOn = [500_00, "2027-02-05", null, "active"]

      const owing = async (owed: number, startsOn: DateKey = "2027-01-05", accountId = bank) => {
        app = await open({
          accountTypes: startTypes,
          accounts: [
            ...[accountRow("Main bank"), accountRow("Second bank", { position: 1 })],
            ...[loan, car],
          ],
          balanceChecks: [
            checkRow("Main bank", 40_000_00, { date: "2027-01-01" }),
            checkRow("Second bank", 0, { date: "2027-01-01" }),
            checkRow("Bike loan", -owed, { date: "2027-01-01" }),
            checkRow("Car loan", 0, { date: "2027-01-01" }),
          ],
          items: [itemRow("Bike loan", { ...payment, accountId, startsOn, rateBps: 0 })],
          ...(startsOn < "2027-01-01" && {
            settlements: [settlementRow("Bike loan", startsOn, { result: "skipped" })],
          }),
        })
        on("2027-01-02")
      }
      beforeEach(async () => {
        await owing(3_500_00)
        const of = { itemId: idOf("Bike loan"), date: "2027-01-05", result: "paid" } as const
        await app.settle({ ...of, entry: typed(3_500_00) })
      })

      it.each([
        ["is deleted, as it has not gone out", notOut],
        [
          "went to another account",
          () =>
            app.saveEntry({
              ...{ ...typed(3_500_00, idOf("Second bank")), version: 1, bill: "reopened" },
            }),
        ],
      ] as const)("goes on with its payment when what paid it %s", async (_, correct) => {
        await stop()
        expect(await items()).toEqual([stopped])
        await correct()
        expect(await items()).toEqual([waits, goesOn])
        const snapshot = await app.snapshot()
        expect(debtOf(snapshot).loans[0]).toMatchObject({
          ...{ owed: 3_500_00, state: { payment: 500_00, nextPayment: "2027-02-05" } },
          alone: { ends: "on", date: "2027-07-05" },
        })
        expect((await app.account("Bike loan")).payment).toMatchObject({ stopped: false })
        const plan = planFor(debtOf(snapshot), 1_000_00)
        if (plan === null) throw new Error("nothing to plan")
        const { was, now, from, payerId } = plan
        const shown = said(raised(snapshot, { loanId: loan.id, amount: now }))
        await app.saveLoanPlan({ loanId: loan.id, was, now, from, payerId })
        expect(said(await app.snapshot())).toEqual(shown)
      })

      it("goes on with its payment when what time had paid has not gone out", async () => {
        await owing(400_00)
        on("2027-01-07")
        await app.assumeBills()
        expect((await app.account("Bike loan")).balance).toBe(0)
        await stop()
        await app.settle({ itemId: idOf("Bike loan"), date: "2027-01-05", result: "reopened" })
        const [, next] = await items()
        expect(next).toEqual(goesOn)
        expect(debtOf(await app.snapshot()).loans[0]?.state).toMatchObject({ payment: 500_00 })
      })

      const versionNow = async () =>
        (await app.rows("transactions")).find(({ id }) => id === paidId)?.version ?? 0
      const ofDate = { itemId: idOf("Bike loan"), date: "2027-01-05" } as const

      it.each([
        ["is deleted and its date skipped", "its date", () => notOut("skipped")],
        [
          "was less after all",
          "its date",
          async () => app.saveEntry({ ...typed(3_000_00), version: await versionNow() }),
        ],
        ["was no payment of it, and is deleted", "nothing planned", () => notOut()],
        [
          "was no payment of it, and was less after all",
          "nothing planned",
          async () => app.saveEntry({ ...typed(3_000_00), version: await versionNow() }),
        ],
        [
          "was no payment of it, and went to another account",
          "nothing planned",
          async () =>
            app.saveEntry({ ...typed(3_500_00, idOf("Second bank")), version: await versionNow() }),
        ],
        [
          "was no payment of it, and is something that the loan gave",
          "nothing planned",
          async () =>
            app.saveEntry({
              ...{ ...typed(1_000_00, bank), accountId: loan.id, version: await versionNow() },
            }),
        ],
        ["had left something, by a look at the loan", "its date", () => seenOn(-700_00)],
      ] as const)(
        "A119: goes on with its payment when what paid it %s",
        async (_, pays, correct) => {
          if (pays === "nothing planned") {
            await owing(3_500_00)
            await app.saveEntry({ ...typed(3_500_00), notFor: [ofDate.itemId] })
          }
          app.clock.now += 1
          await stop()
          app.clock.now += 1
          await correct()
          const first = pays === "nothing planned" ? "2027-01-05" : "2027-02-05"
          expect((await items()).at(-1)).toEqual([500_00, first, null, "active"])
          const snapshot = await app.snapshot()
          expect(nextPayment(snapshot, loan.id)).toMatchObject({ date: first, amount: 500_00 })
          expect((await app.account("Bike loan")).payment).toMatchObject({ stopped: false })
        },
      )

      it("A119: stays stopped where the loan gives more, and where it owes nothing still", async () => {
        await stop()
        await move("Bike loan", "Main bank", 1_000_00)
        expect(await items()).toEqual([stopped])
        // Nothing is corrected by words, nor by a look that finds just that.
        app.clock.now += 1
        const same = { ...typed(3_500_00), note: "All of it", version: await versionNow() }
        await app.saveEntry(same)
        await seenOn(-1_000_00, -1_000_00)
        expect(await items()).toEqual([stopped])
        await owing(3_500_00)
        await app.settle({ ...ofDate, result: "paid", entry: typed(3_600_00) })
        await stop()
        await app.saveEntry({ ...typed(3_500_00), version: await versionNow() })
        expect(await items()).toEqual([stopped])
      })

      it("A118: gives way to the real payment once it was stopped", async () => {
        await owing(400_00)
        on("2027-01-07")
        await app.assumeBills()
        await stop()
        const before = await app.snapshot()
        const inBank = (await app.account("Main bank")).balance
        const entry = { ...typed(400_00), date: "2027-01-06" } as const
        const made = entryFrom(entry, null, knownFrom(before))
        expect(matchesOf(made, null, before)).toMatchObject([
          { id: ofDate.itemId, due: ofDate.date },
        ])
        // Nothing of it is planned any more, whatever it still knows.
        expect(plannedUntil(before, "2027-12-31")).toEqual([])
        expect(clearedLoans(before)).toEqual([])
        await app.settle({ ...ofDate, result: "paid", entry })
        expect((await app.account("Main bank")).balance).toBe(inBank)
        expect(await app.rows("transactions")).toMatchObject([{ id: paidId, assumed: false }])
      })

      it("A118: is paid again once the real payment was less, and it was stopped", async () => {
        await owing(400_00)
        on("2027-01-07")
        await app.assumeBills()
        await stop()
        const entry = { ...typed(300_00), date: "2027-01-06" } as const
        await app.settle({ ...ofDate, result: "paid", entry })
        expect(await items()).toEqual([[500_00, "2027-01-05", "2027-01-07", "ended"], goesOn])
      })

      it.each([
        ["stopped", stop],
        ["ended with the loan", () => close("Bike loan")],
      ] as const)("A118: is asked about by a look at the bank once it was %s", async (_, end) => {
        await owing(400_00)
        on("2027-01-07")
        await app.assumeBills()
        await end()
        app.clock.now += 1
        const before = await app.snapshot()
        const amount = (await app.account("Main bank")).balance + 400_00
        expect(rowsFor(before, bank, amount)).toMatchObject([
          { name: "Bike loan", happened: true, mustAnswer: true },
        ])
        const look = { accountId: bank, amount }
        await app.checkBalance(checkFor(before, look, { answers: { "Bike loan": false } }))
        expect((await app.account("Bike loan")).balance).toBe(-400_00)
        // It ended on the day on which somebody stopped it, and the date that waits is before that.
        const until = [500_00, "2027-01-05", "2027-01-07", "active"]
        expect(await items()).toEqual([until, goesOn])
      })

      it("goes on with its payment when what paid it is something that the loan gave", async () => {
        await stop()
        await app.saveEntry({
          ...{ ...typed(1_000_00, bank), accountId: loan.id, version: 1, bill: "reopened" },
        })
        expect(await items()).toEqual([waits, goesOn])
        expect(debtOf(await app.snapshot()).left).toBe(4_500_00)
      })

      it.each([
        ["a date of it", false],
        ["nothing planned", true],
      ])("goes on when what paid %s is what the loan gave as planned", async (_, isAlone) => {
        if (isAlone) {
          await owing(3_500_00)
          await app.saveEntry({ ...typed(3_500_00), notFor: [ofDate.itemId] })
        }
        await stop()
        const planned = idOf("To the bank")
        await app.saveItem({
          ...{ id: planned, version: 0, entryKind: "move", label: "move", name: "To the bank" },
          ...{ amount: 1_000_00, accountId: loan.id, toAccountId: bank, startsOn: "2027-01-08" },
          ...{ rule: { repeats: "once" }, categoryId: null, goalId: null, isMainIncome: false },
          ...{ trialEnds: null, tracksUse: false, cancelUrl: null },
        })
        on("2027-01-09")
        const given = { ...typed(1_000_00, bank), accountId: loan.id, version: 1 }
        const of = { itemId: planned, date: "2027-01-08", result: "paid" } as const
        await app.settle({ ...of, entry: { ...given, ...(!isAlone && { bill: "reopened" }) } })
        const payments = (await items()).filter(([amount]) => amount === 500_00)
        expect(payments.at(-1)?.at(-1)).toBe("active")
        if (!isAlone) expect(payments).toEqual([waits, goesOn])
        expect(debtOf(await app.snapshot()).left).toBe(4_500_00)
      })

      it("is gone, and gets something extra, after the month that is skipped ahead", async () => {
        await owing(1_200_00)
        const of = (date: DateKey) => ({ itemId: idOf("Bike loan"), date })
        await app.settle({ ...of("2027-01-05"), result: "paid", entry: typed(1_200_00) })
        await app.settle({ ...of("2027-02-05"), result: "skipped" })
        await notOut()
        const snapshot = await app.snapshot()
        const days = plannedUntil(snapshot, "2027-12-31").map(({ due }) => due)
        expect(days).toEqual(["2027-01-05", "2027-03-05", "2027-04-05"])
        const debt = debtOf(snapshot)
        expect(debt.loans[0]?.alone).toMatchObject({ ends: "on", date: "2027-04-05" })

        const plan = planFor(debt, 200_00)
        if (plan === null) throw new Error("nothing to plan")
        const { was, now, from, payerId } = plan
        expect(from).toBe("2027-03-05")
        const shown = said(raised(snapshot, { loanId: loan.id, amount: now }))
        await app.saveLoanPlan({ loanId: loan.id, was, now, from, payerId })
        expect((await items())[1]).toEqual([700_00, from, null, "active"])
        expect(said(await app.snapshot())).toEqual(shown)
      })

      it("is as it was once Undo takes the correction back", async () => {
        await stop()
        const before = [await items(), said(await app.snapshot()), await app.lists()]
        const { changeId } = await notOut()
        await app.undo({ changeId })
        const { accounts, ...lists } = await app.lists()
        const versions = accounts.map((account) => ({
          ...account,
          version: expect.any(Number) as number,
        }))
        expect([await items(), said(await app.snapshot()), { ...lists, accounts }]).toEqual([
          ...before.slice(0, 2),
          { ...(before[2] as object), accounts: versions },
        ])
      })

      it.each([
        ["nothing is owed on it", 0],
        ["too much was paid", 200_00],
      ] as const)("plans nothing when %s all the same", async (_, holds) => {
        app.clock.now += 1
        await seenOn(holds)
        await stop()
        await notOut()
        expect(await items()).toEqual([waits, goesOn])
        const snapshot = await app.snapshot()
        expect(plannedUntil(snapshot, "2027-12-31")).toEqual([])
        expect(debtOf(snapshot)).toMatchObject({ left: 0, loans: [] })
      })

      it("only waits with that date where its payment goes on already", async () => {
        await move("Bike loan", "Main bank", 1_000_00)
        await withTerms({ payment: 700_00 })
        const later = [700_00, "2027-02-05", null, "active"]
        const before = await items()
        expect(before[1]).toEqual(later)
        await notOut()
        expect(await items()).toEqual([[...(before[0] ?? []).slice(0, 3), "active"], later])
      })

      it.each([
        ["before its first day, while the loan is open", "2027-01-05", false],
        ["before its first day, while the loan is closed", "2027-01-05", true],
        ["later, while the loan is open", "2026-12-05", false],
        ["later, while the loan is closed", "2026-12-05", true],
      ] as const)(
        "keeps the day that waits when the next one moves before it: paid %s",
        async (_, startsOn, isClosed) => {
          await owing(3_500_00, startsOn)
          const of = { itemId: idOf("Bike loan"), date: "2027-01-05", result: "paid" } as const
          await app.settle({ ...of, entry: typed(3_500_00) })
          await stop()
          await move("Bike loan", "Main bank", 1_000_00)
          await withTerms({ paymentDay: 20 })
          await notOut()
          const isWaiting = [500_00, startsOn, "2027-01-05", "active"]
          expect(await items()).toEqual([isWaiting, [500_00, "2027-01-20", null, "active"]])
          if (isClosed) {
            await move("Main bank", "Bike loan", 4_500_00)
            await close("Bike loan")
          }
          await withTerms({ paymentDay: 3 })
          if (isClosed) await app.reopenAccount(await app.account("Bike loan"))
          expect(await items()).toEqual([isWaiting, [500_00, "2027-02-03", null, "active"]])
          const days = plannedUntil(await app.snapshot(), "2027-02-28").map(({ due }) => due)
          if (!isClosed) expect(days).toEqual(["2027-01-05", "2027-02-03"])
        },
      )

      it("forgets the day that waited once the next one came in its place", async () => {
        await owing(3_500_00, "2026-12-05")
        const of = { itemId: idOf("Bike loan"), date: "2027-01-05", result: "paid" } as const
        await app.settle({ ...of, entry: typed(3_500_00) })
        await notOut()
        for (const [paymentDay, last, first] of [
          [20, "2027-01-04", "2027-01-20"],
          [4, "2027-01-03", "2027-01-04"],
        ] as const) {
          await withTerms({ paymentDay })
          expect(await items()).toEqual([
            [500_00, "2026-12-05", last, "active"],
            [500_00, first, null, "active"],
          ])
        }
      })

      describe("by an account that is closed by now", () => {
        const second = idOf("Second bank")
        it("is not corrected before that one is shown again", async () => {
          await owing(500_00, "2027-01-05", second)
          const of = { itemId: idOf("Bike loan"), date: "2027-01-05", result: "paid" } as const
          await app.settle({ ...of, entry: typed(500_00) })
          await stop()
          await close("Second bank")
          const before = [await items(), await app.rows("transactions")]
          await expect(notOut()).rejects.toThrow("Second bank")
          expect([await items(), await app.rows("transactions")]).toEqual(before)

          await app.reopenAccount(await app.account("Second bank"))
          await notOut()
          expect(await items()).toEqual([waits, goesOn])
        })

        it("is not started again with another one while a day of it waits", async () => {
          await owing(500_00, "2027-01-05", second)
          on("2027-01-05")
          await app.saveEntry({ ...typed(500_00), notFor: [idOf("Bike loan")] })
          await stop()
          await close("Second bank")
          await move("Bike loan", "Main bank", 3_000_00)
          await expect(withTerms({ paidFromId: bank })).rejects.toThrow(
            "Second bank pays Bike loan and is closed. Show that one first.",
          )
          on("2027-01-07")
          await app.assumeBills()
          const { balance, closed } = await app.account("Second bank")
          expect({ balance, closed }).toEqual({ balance: 0, closed: true })
        })
      })

      it("leaves what it gave to the next loan with that one", async () => {
        const form = await edit("Car loan", { opening: null })
        await app.saveAccount({
          ...form,
          details: { rateBps: 0, payment: 900_00, paymentDay: 12, paidFromId: bank },
        })
        await move("Car loan", "Main bank", 9_000_00)
        const ofCar = async () => debtOf(await app.snapshot()).loans.find(({ id }) => id === car.id)
        await stop({ loanId: car.id, was: 900_00, payerId: bank })
        expect((await ofCar())?.state?.payment).toBe(1_400_00)
        const ended = await items()
        const corrected = await notOut()
        const both = debtOf(await app.snapshot()).loans.map(({ name, state }) => [
          name,
          state?.payment,
        ])
        expect(both.toSorted()).toEqual([
          ["Bike loan", 500_00],
          ["Car loan", 1_400_00],
        ])
        await app.undo(corrected)
        expect(await items()).toEqual(ended)
      })
    })

    it("has one payment when it comes back before the first", async () => {
      await start("2027-01-05")
      await app.reopenAccount(await app.account("Bike loan"))
      expect(await items()).toEqual([[500_00, "2027-01-05", null, "active"]])
    })
  })

  describe("bringing one back", () => {
    it("is refused while its name is taken, or its payer is closed", async () => {
      app = await open({
        accountTypes: startTypes,
        accounts: [
          accountRow("Main bank", { closedAt: 1 }),
          accountRow("Second bank"),
          cardRow("Card", { closedAt: 1 }),
          accountRow("Old", { name: "Second bank", nameKey: "second bank", closedAt: 1 }),
        ],
        balanceChecks: ["Main bank", "Second bank", "Card", "Old"].map((name) => checkRow(name, 0)),
      })
      const { accounts } = await app.lists()
      const again = (id: string) => {
        const found = accounts.find((one) => one.id === id)
        if (found === undefined) throw new Error("gone")
        return refusal(app.reopenAccount(found))
      }
      expect(await again(idOf("Old"))).toBe(
        "You already have an account with that name. Rename that one first.",
      )
      expect(await again(idOf("Card"))).toBe(
        "Main bank pays Card and is closed. Show that one first.",
      )
      expect(await again(idOf("Main bank"))).toBe("stored")
      expect(await again(idOf("Card"))).toBe("stored")
    })

    it("comes back together with the account that pays it, when both are left at something", async () => {
      const day = "2026-12-24"
      app = await open({
        accountTypes: startTypes,
        accounts: [
          accountRow("Main bank"),
          accountRow("Old bank", { position: 1 }),
          accountRow("Bike loan", { typeId: typeOf("Loan").id, position: 2 }),
        ],
        balanceChecks: [
          checkRow("Main bank", 0),
          checkRow("Old bank", 9_00),
          checkRow("Bike loan", -9_00),
        ],
        items: [
          itemRow("Bike loan", {
            ...{ entryKind: "move", label: "loan", accountId: idOf("Old bank") },
            ...{ toAccountId: idOf("Bike loan"), startsOn: "2027-01-05" },
          }),
        ],
        transactions: [
          entryRow("Last payment", {
            ...{ kind: "move", accountId: idOf("Old bank"), toAccountId: idOf("Bike loan") },
            ...{ amount: 9_00, date: day, categoryId: null },
          }),
        ],
      })
      await close("Bike loan")
      await close("Old bank")
      const removed = await app.removeEntry({ id: idOf("Last payment"), version: 1 })
      expect(removed.reopened.toSorted()).toEqual(["Bike loan", "Old bank"])
      expect(await app.account("Bike loan")).toMatchObject({ closed: false, balance: -9_00 })
      expect(await app.account("Old bank")).toMatchObject({ closed: false, balance: 9_00 })
    })
  })

  describe("their order", () => {
    const names = async () => (await app.lists()).accounts.map(({ name }) => name)
    const ids = async () => (await app.lists()).accounts.map(({ id }) => id)

    it("is stored in one commit that can be undone", async () => {
      await app.saveAccount(newAccount("Cash", "Cash"))
      const revision = await app.revision()
      const moved = await app.reorder({ list: "accounts", ids: (await ids()).toReversed() })
      expect(await names()).toEqual(["Cash", "Second bank", "Main bank"])
      expect(await app.revision()).toBe(revision + 1)
      await app.undo(moved)
      expect(await names()).toEqual(["Main bank", "Second bank", "Cash"])
    })

    it("stores nothing when it is the one there is", async () => {
      expect(await app.reorder({ list: "accounts", ids: await ids() })).toEqual({ changeId: null })
      expect(await app.revision()).toBe(0)
    })

    it("does not lose an account that another device added or closed meanwhile", async () => {
      const [main = "", second = ""] = await ids()
      await app.saveAccount(newAccount("Cash", "Cash"))
      await app.reorder({ list: "accounts", ids: [second, newId(), main, main] })
      expect(await names()).toEqual(["Second bank", "Main bank", "Cash"])
    })

    it("keeps every account when two devices reorder at once", async () => {
      const order = await ids()
      const both = await Promise.allSettled([
        app.reorder({ list: "accounts", ids: order.toReversed() }),
        app.reorder({ list: "accounts", ids: order.toReversed() }),
      ])
      expect(both.map(({ status }) => status)).toContain("fulfilled")
      expect(await names()).toEqual(["Second bank", "Main bank"])
    })
  })

  describe("types", () => {
    const mealCard = (change = {}) => ({
      id: idOf("Meal card"),
      version: 0,
      name: "Meal card",
      icon: "food" as const,
      behaviour: "spend" as const,
      ...change,
    })
    const typeNames = async () => (await app.lists()).types.map(({ name }) => name)

    it("are added at the end, renamed and removed", async () => {
      await app.saveType(mealCard())
      expect((await typeNames()).at(-1)).toBe("Meal card")
      await app.saveType(mealCard({ version: 1, name: "Food card", icon: "card" }))
      const { types } = await app.lists()
      expect(types.at(-1)).toMatchObject({ name: "Food card", icon: "card", version: 2 })
      const removed = await app.removeType({ id: idOf("Meal card"), version: 2 })
      expect(await typeNames()).toHaveLength(7)
      await app.undo(removed)
      expect((await typeNames()).at(-1)).toBe("Food card")
    })

    it("are of cash only while money is spent from them", async () => {
      const isCash = async () =>
        (await app.lists()).types.find(({ id }) => id === typeOf("Cash").id)?.cash
      const cash = { ...typeOf("Cash"), name: "Purse" }
      await app.saveType(cash)
      expect(await isCash()).toBe(true)
      const saved = await app.saveType({ ...cash, version: 2, behaviour: "loan" })
      expect(await isCash()).toBe(false)
      await app.undo(saved)
      expect(await isCash()).toBe(true)
    })

    it("have names of their own", async () => {
      expect(await refusal(app.saveType(mealCard({ name: "WALLET" })))).toBe(
        "You already have a type with that name.",
      )
    })

    it("keep their behaviour once an account uses them, open or closed", async () => {
      const bank = { ...typeOf("Bank account"), name: "Bank" }
      expect(await refusal(app.saveType(bank))).toBe("stored")
      expect(await refusal(app.saveType({ ...bank, version: 2, behaviour: "aside" }))).toBe(
        "This cannot change while accounts use it.",
      )
      expect(await refusal(app.removeType({ ...bank, version: 2 }))).toBe(
        "2 accounts use this type. Give them another one first.",
      )
      await app.saveType(mealCard())
      expect(await refusal(app.saveType(mealCard({ version: 1, behaviour: "loan" })))).toBe(
        "stored",
      )
    })

    it("are reordered like accounts", async () => {
      const { types } = await app.lists()
      await app.reorder({ list: "types", ids: types.map(({ id }) => id).toReversed() })
      expect((await typeNames())[0]).toBe("Loan")
    })
  })
})

it("never moves what a loan was charged, however often its terms change", async () => {
  const [, open] = moneyWorlds[1]
  let seed = 7
  const random = (below: number) => (seed = (seed * 16_807) % 2_147_483_647) % below
  for (let round = 0; round < 60; round++) {
    const app = await open({
      accountTypes: startTypes,
      accounts: [accountRow("Main bank")],
      balanceChecks: [checkRow("Main bank", 0)],
    })
    await app.saveAccount(newAccount("Bike loan", "Loan", loanDetails, 60_000_00))
    for (let step = 0; step < 12; step++) {
      app.clock.today = addDays(app.clock.today, random(25))
      const before = await app.account("Bike loan")
      const { id, version, typeId, behaviour, colour } = before
      const details = { ...loanDetails, paymentDay: 1 + random(28), rateBps: 100 * random(30) }
      const name = "Bike loan"
      await app.saveAccount({
        ...{ id, version, name, typeId, behaviour, colour, opening: null },
        details,
      })
      const { balance, loan } = await app.account("Bike loan")
      expect(balance).toBe(before.balance)

      const { today } = app.clock
      const items = (await app.rows("items")).sort((a, b) => a.startsOn.localeCompare(b.startsOn))
      const paid = items.flatMap((item) => occurrences(item, "2026-12-25", today))
      expect(new Set(paid.map((day) => day.slice(0, 7))).size).toBe(paid.length)
      // Each goes on adding interest on its day until the next one begins.
      const charged = items.flatMap((item, index) => {
        const next = items[index + 1]
        const endsOn = next ? addDays(next.startsOn, -1) : null
        return occurrences({ ...item, endsOn }, "2026-12-25", today)
      })
      if (loan === null) throw new Error("no loan")
      expect(interestAddedUpTo(loan, "2026-12-25", today)).toBe(charged.at(-1) ?? "2026-12-25")
    }
  }
})

it("puts a hundred categories in order within the statements of one request", async () => {
  const [, open] = moneyWorlds[0]
  const many = Array.from({ length: 100 }, (_row, position) =>
    categoryRow(`Category ${String(position)}`, { position }),
  )
  const app = await open({ categories: many })
  const batch = vi.spyOn(env.DB, "batch")
  await app.reorder({ list: "out", ids: many.map(({ id }) => id).toReversed() })
  const sent = batch.mock.calls.reduce((sum, [statements]) => sum + statements.length, 0)
  batch.mockRestore()
  // The session and the revision take four more.
  expect(sent).toBeLessThanOrEqual(16)
  expect((await app.lists()).categories[0]).toMatchObject({ name: "Category 99" })
})
