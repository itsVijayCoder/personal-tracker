import { describe, expect, it } from "vitest"
import type { AccountInput, EntryInput } from "../../src/modules/money/domain"
import { debtOf, type StoredItem } from "../../src/modules/timeline/domain"
import type { DateKey } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  billRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  personRow,
  settlementRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { plannedOnClosed } from "../helpers/on-closed"
import { storedRows } from "../helpers/stored-rows"
import { expectTooLate } from "../helpers/too-late"
import type { MoneyApp } from "../memory/money-app"
import type { Start } from "../memory/world"
import { moneyWorlds, refusal } from "./money-worlds"

/*
 * Nothing that is planned leaves from an account that is closed, or goes to one. Whatever would bring
 * it back says which account has to be shown first, and then it does.
 */

const [old, bank] = [idOf("Old bank"), idOf("Main bank")]
const [card, loan] = [idOf("Everyday card"), idOf("Bike loan")]
const today: DateKey = "2026-12-25"
const last: DateKey = "2026-12-05"

/** Entered before the last look at each account, so nothing of it is left in the old bank. */
const past = (name: string, item: Partial<StoredItem>) => ({
  transactions: [
    entryRow(`${name} paid ${last}`, {
      ...{ kind: item.entryKind ?? "out", accountId: item.accountId ?? old, itemId: idOf(name) },
      ...{ toAccountId: item.toAccountId ?? null, amount: 500_00, date: last },
      categoryId: item.categoryId ?? null,
    }),
  ],
  settlements: [settlementRow(name, last)],
})
const planned = (name: string, change: Partial<StoredItem>) =>
  itemRow(name, { accountId: old, startsOn: last, ...change })

describe.each(moneyWorlds)("an account that is closed, in %s", (_, open) => {
  let app: MoneyApp

  const start = async (more: Start = {}) => {
    app = await open({
      accountTypes: startTypes,
      categories: startCategories,
      ...more,
      accounts: [
        accountRow("Main bank"),
        accountRow("Old bank", { position: 1 }),
        personRow("Ravi"),
        ...(more.accounts ?? []),
      ],
      balanceChecks: [
        checkRow("Main bank", 50_000_00),
        checkRow("Old bank", 0),
        checkRow("Ravi", 0),
        ...(more.balanceChecks ?? []),
      ],
      transactions: [
        entryRow("Long ago", { accountId: old, date: "2026-11-02" }),
        ...(more.transactions ?? []),
      ],
    })
    app.clock.today = today
  }
  const close = async (name = "Old bank") => {
    const { id, version } = await app.account(name)
    return app.closeAccount({ id, version, insteadId: null })
  }
  const show = async (name = "Old bank") => app.reopenAccount(await app.account(name))
  const end = async (name: string) => {
    const row = (await app.rows("items")).find((one) => one.name === name)
    return app.endItem({ id: row?.id ?? "", version: row?.version ?? 0 })
  }
  const payFrom = async (name: string, paidFromId: string) => {
    const account = await app.account(name)
    const { id, version, typeId, behaviour, colour, counts, limit, payment } = account
    const details: AccountInput["details"] = {
      counts,
      ...(account.card && { ...account.card, limit, paidFromId }),
      ...(account.loan &&
        payment && {
          ...{ rateBps: account.loan.rateBps, paymentDay: account.loan.paymentDay },
          ...{ payment: payment.amount, paidFromId },
        }),
    }
    const input = { id, version, name, typeId, behaviour, colour, opening: null, details }
    return app.saveAccount(input)
  }

  /** It is refused, nothing of it is stored, and it works once the account is there again. */
  const waitsFor = async (does: () => Promise<unknown>, told: string) => {
    expect(await plannedOnClosed(app)).toEqual([])
    const before = await storedRows(app)
    expect(await refusal(does())).toBe(told)
    expect(await storedRows(app)).toEqual(before)
    await show()
    await does()
    expect(await plannedOnClosed(app)).toEqual([])
  }
  const pays = (name: string) => `Old bank pays ${name} and is closed. Show that one first.`
  const goesTo = (name: string) => `${name} goes to Old bank, which is closed. Show that one first.`

  const food = { categoryId: categoryOf("Food").id }
  const kinds: [string, Partial<StoredItem>, (name: string) => string][] = [
    ["a bill", food, pays],
    ["a subscription", { ...food, label: "subscription" }, pays],
    [
      "an income",
      { entryKind: "in", label: "income", categoryId: categoryOf("Salary").id },
      goesTo,
    ],
    ["a transfer out of it", { entryKind: "move", label: "move", toAccountId: bank }, pays],
    [
      "a transfer into it",
      { entryKind: "move", label: "move", accountId: bank, toAccountId: old },
      goesTo,
    ],
  ]

  describe.each(kinds)("with %s", (_kind, change, told) => {
    it("that is over waits again once it is shown", async () => {
      await start({ items: [planned("Monthly", change)], ...past("Monthly", change) })
      await end("Monthly")
      await close()
      const of = { itemId: idOf("Monthly"), date: last, result: "reopened" } as const
      // What was entered for it is gone, so the old bank holds what it held.
      const [paid] = (await app.rows("transactions")).filter(({ itemId }) => itemId !== null)
      const removes = () =>
        app.removeEntry({ id: paid?.id ?? "", version: paid?.version ?? 0, bill: of.result })
      await waitsFor(removes, told("Monthly"))
      const [settled] = await app.rows("settlements")
      expect(settled).toMatchObject({ date: last, result: "reopened" })
    })
  })

  it("cannot be closed again with Undo once something else was stored", async () => {
    await start({ items: [planned("Rent", { ...food, startsOn: "2027-01-05" })] })
    const ended = await end("Rent")
    await close()
    await expectTooLate(app, ended)
    const shown = await show()
    await app.undo(shown)
    expect((await app.account("Old bank")).closed).toBe(true)
  })

  describe("and is not at zero by now", () => {
    const others: Start = {
      accounts: [
        cardRow("Everyday card", { position: 2, paidFromId: bank }),
        accountRow("Bike loan", { position: 3, typeId: typeOf("Loan").id }),
      ],
      balanceChecks: [checkRow("Everyday card", 0), checkRow("Bike loan", 0)],
      transactions: [card, loan].map((accountId) =>
        entryRow(`Used ${accountId}`, { accountId, date: "2026-11-02" }),
      ),
      items: [
        itemRow("Bike loan", {
          ...{ entryKind: "move", label: "loan", accountId: bank, toAccountId: loan },
          ...{ startsOn: "2027-01-05", rateBps: 0 },
        }),
      ],
    }

    it.each(["Old bank", "Everyday card", "Bike loan"])(
      "stays open with Undo of showing it: %s",
      async (name) => {
        await start(others)
        await close(name)
        const shown = await show(name)
        const [from, to] = name === "Old bank" ? [bank, old] : [idOf(name), bank]
        const moved = await app.saveEntry({
          ...{ id: newId(), version: 0, kind: "move", accountId: from, toAccountId: to, note: "" },
          ...{ amount: 900_00, date: today, categoryId: null },
          ...{ beforeCheck: false, toBeforeCheck: false },
        })
        await expectTooLate(app, shown)
        await app.undo(moved)
        await expectTooLate(app, shown)
        expect(await app.account(name)).toMatchObject({ closed: false, balance: 0 })
      },
    )
  })

  it("does not keep anybody from changing something else, when something was left on it", async () => {
    await start({
      accounts: [accountRow("Left bank", { position: 3, closedAt: 1 })],
      balanceChecks: [checkRow("Left bank", 0)],
      items: [
        planned("Left over", { ...food, accountId: idOf("Left bank"), startsOn: "2027-01-05" }),
        planned("Rent", { ...food, startsOn: "2027-01-05" }),
      ],
    })
    const ended = await end("Rent")
    expect(await refusal(app.undo(ended))).toBe("stored")
    await end("Rent")
    await close()
    expect(await refusal(show())).toBe("stored")
  })

  it("keeps no plan with a friend, also none from before it was ended with the account", async () => {
    const between = (name: string, change: Partial<StoredItem>) =>
      itemRow(name, {
        ...({ entryKind: "move", label: "move", categoryId: null } as const),
        ...{ amount: 500_00, rule: { repeats: "once" }, ...change },
      })
    await start({
      accounts: [accountRow("Shut bank", { position: 2, closedAt: 1 })],
      balanceChecks: [checkRow("Shut bank", 0)],
      items: [
        // Nothing is open, so there is nothing left of it.
        between("Back from Ravi", {
          ...{ accountId: idOf("Ravi"), toAccountId: idOf("Shut bank") },
          ...{ startsOn: "2027-01-05", since: 1 },
        }),
        between("For Ravi", { accountId: bank, toAccountId: idOf("Ravi"), startsOn: "2026-12-26" }),
      ],
    })
    expect(await plannedOnClosed(app)).toEqual([])
    app.clock.today = "2026-12-27"
    app.clock.now += 2 * 86_400_000
    await app.assumeBills()
    // Ravi owes something by now.
    expect((await app.rows("transactions")).map(({ amount }) => amount)).toContain(500_00)
    expect(await plannedOnClosed(app)).toEqual([])
    const plans = (await app.rows("items")).filter(({ since }) => since !== null)
    expect(plans).toMatchObject([{ status: "ended", updatedAt: app.clock.now }])
    expect(await app.assumeBills()).toEqual({ settled: 0 })
  })

  describe("that had paid a loan", () => {
    const payment = planned("Bike loan", {
      ...{ entryKind: "move", label: "loan", toAccountId: loan, startsOn: "2027-01-05" },
    })
    const withLoan = (owed: number) =>
      start({
        transactions: [
          entryRow("Borrowed", {
            kind: "move",
            accountId: loan,
            toAccountId: bank,
            date: "2026-11-02",
          }),
        ],
        accounts: [accountRow("Bike loan", { typeId: typeOf("Loan").id, position: 2 })],
        balanceChecks: [checkRow("Bike loan", -owed)],
        items: [payment],
      })
    it("does so again when the loan is shown, once it is shown", async () => {
      await withLoan(0)
      await close("Bike loan")
      await close()
      await waitsFor(() => show("Bike loan"), pays("Bike loan"))
    })

    it("does not do so by the job, which stores all the rest and says that nothing pays it", async () => {
      // Something that another version of the app had left: it still pays into the loan that is closed.
      const into = { entryKind: "move", label: "move", accountId: bank, toAccountId: loan } as const
      await start({
        accounts: [
          accountRow("Bike loan", { typeId: typeOf("Loan").id, position: 2, closedAt: 1 }),
        ],
        balanceChecks: [checkRow("Bike loan", -3_000_00)],
        items: [
          { ...payment, status: "ended", endsOn: "2026-12-20" },
          planned("Extra", { ...into, startsOn: "2026-12-24", rule: { repeats: "once" } }),
          planned("Water", {
            ...food,
            accountId: bank,
            startsOn: "2026-12-24",
            rule: { repeats: "once" },
          }),
        ],
      })
      await close()
      expect(await app.assumeBills()).toEqual({ settled: 2 })
      const paid = (await app.rows("settlements")).filter(({ result }) => result === "paid")
      expect(paid.map(({ itemId }) => itemId).toSorted()).toEqual(
        [idOf("Extra"), idOf("Water")].toSorted(),
      )
      expect(await app.account("Old bank")).toMatchObject({ closed: true, balance: 0 })
      expect(await app.account("Bike loan")).toMatchObject({
        ...{ closed: false, balance: -2_500_00, payment: { stopped: true } },
      })
      expect(await plannedOnClosed(app)).toEqual([])
      const [owing] = debtOf(await app.snapshot()).loans
      expect(owing).toMatchObject({ name: "Bike loan", state: null })
    })
  })

  describe("that had paid a card", () => {
    const withCard = (more: Start = {}, owed = 0) =>
      start({
        ...more,
        accounts: [cardRow("Everyday card", { position: 2, paidFromId: old })],
        balanceChecks: [checkRow("Everyday card", -owed)],
      })

    it("does so again when the card comes back, once it is shown", async () => {
      await withCard({ transactions: [entryRow("Lunch", { accountId: card, date: "2026-11-02" })] })
      await close("Everyday card")
      await close()
      await waitsFor(() => show("Everyday card"), pays("Everyday card"))
    })

    it("gets an older bill of it back once it is shown", async () => {
      await withCard({ cardStatements: [billRow("Everyday card", { reopened: true })] }, 3_000_00)
      app.clock.today = "2027-01-10"
      await payFrom("Everyday card", bank)
      const paid: EntryInput = {
        ...{ id: newId(), version: 0, kind: "move", accountId: bank, toAccountId: card, note: "" },
        ...{ amount: 3_000_00, date: app.clock.today, categoryId: null },
        ...{ beforeCheck: false, toBeforeCheck: false },
      }
      await app.saveEntry(paid)
      await close()
      await waitsFor(
        () => app.removeEntry({ id: paid.id, version: 1 }),
        pays("the bill of Everyday card"),
      )
    })

    it("is not closed while an older bill of it waits to leave from there", async () => {
      await withCard({ cardStatements: [billRow("Everyday card", { reopened: true })] }, 3_000_00)
      app.clock.today = "2027-01-10"
      await payFrom("Everyday card", bank)
      expect(await refusal(close())).toBe(
        "The bill of Everyday card still uses it. Change or end that first.",
      )
      expect(await plannedOnClosed(app)).toEqual([])
    })
  })
})
