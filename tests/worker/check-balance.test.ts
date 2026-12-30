import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { cardBills, openBill, type StoredGoal } from "../../src/modules/money/domain"
import {
  safeToSpend,
  type StoredItem,
  type StoredSettlement,
} from "../../src/modules/timeline/domain"
import { addDays, type DateKey } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  billRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  goalRow,
  idOf,
  itemRow,
  personRow,
  settlementRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { checkFor, rowsFor, type Said } from "../helpers/check-balance"
import type { MoneyApp } from "../memory/money-app"
import type { Start } from "../memory/world"
import { moneyWorlds, refusal } from "./money-worlds"

/*
 * What happens to the money when somebody types the real figure of an account. Christmas Day 2026,
 * with every account checked on 20 December unless told otherwise. The numbers are those of the
 * table in the spec, "Checking the balance".
 */

const today: DateKey = "2026-12-25"
const ago = (days: number) => addDays(today, -days)
const [bank, card, cash, savings, ravi, loan] = [
  "Main bank",
  "Everyday card",
  "Cash",
  "Savings",
  "Ravi",
  "Bike loan",
].map(idOf) as [string, string, string, string, string, string]
const rupees = (some: number) => some * 100

/** Something that happens once. */
const once = (name: string, startsOn: DateKey, amount: number, change: Partial<StoredItem> = {}) =>
  itemRow(name, { rule: { repeats: "once" }, startsOn, amount: rupees(amount), ...change })
const income = { entryKind: "in", label: "income" } as const

interface Given {
  /** In rupees, by the names of the accounts. */
  holds?: Partial<Record<string, number>>
  checkedOn?: Partial<Record<string, DateKey>>
  items?: StoredItem[]
  /** The items that the app took as paid, each on its first day. */
  assumed?: readonly string[]
  settlements?: StoredSettlement[]
  /** A bill of ₹3,000 of 10 December. */
  billDue?: DateKey
  goals?: StoredGoal[]
}

/** What an account opens with so that it holds what is asked for today. */
function startWith({
  holds = {},
  checkedOn = {},
  items = [],
  assumed = [],
  ...rest
}: Given): Start {
  const { settlements = [], billDue, goals = [] } = rest
  const taken = items.filter(({ name }) => assumed.includes(name))
  const guess = billDue !== undefined && billDue < today ? 3_000 : 0
  const before = (name: string) =>
    taken
      .filter(({ accountId }) => accountId === idOf(name))
      .reduce((sum, { amount }) => sum + amount / 100, name === "Main bank" ? guess : 0) -
    (name === "Everyday card" ? guess : 0)
  const check = (name: string) =>
    checkRow(name, rupees((holds[name] ?? 0) + before(name)), {
      date: checkedOn[name] ?? "2026-12-20",
    })
  const terms = billDue === undefined ? {} : { statementDay: 10, dueDay: Number(billDue.slice(8)) }
  return {
    accountTypes: startTypes,
    categories: startCategories,
    accounts: [
      accountRow("Main bank"),
      cardRow("Everyday card", { position: 1, ...terms }),
      accountRow("Cash", { position: 2, typeId: typeOf("Cash").id }),
      accountRow("Savings", { position: 3, typeId: typeOf("Savings").id }),
      accountRow("Bike loan", { position: 4, typeId: typeOf("Loan").id }),
      personRow("Ravi"),
    ],
    balanceChecks: ["Main bank", "Everyday card", "Cash", "Savings", "Bike loan", "Ravi"].map(
      check,
    ),
    cardStatements:
      billDue === undefined
        ? []
        : [
            billRow("Everyday card", {
              ...{ statementDate: "2026-12-10", dueDate: billDue, amount: rupees(3_000) },
            }),
          ],
    items,
    goals,
    transactions: taken.map(({ id: itemId, name, entryKind: kind, ...item }) =>
      entryRow(`${name} paid ${item.startsOn}`, {
        ...{ itemId, kind, accountId: item.accountId, toAccountId: item.toAccountId },
        ...{ amount: item.amount, date: item.startsOn, assumed: true, note: name },
      }),
    ),
    settlements: [
      ...taken.map(({ name, startsOn }) => settlementRow(name, startsOn)),
      ...settlements,
    ],
  }
}

const rent = once("Rent", ago(2), 5_000)
const electricity = once("Electricity", today, 1_200)
const salary = once("Salary", ago(1), 80_000, income)

it("a check stores all of a busy day within the statements of one request", async () => {
  const [, open] = moneyWorlds[0]
  const many = Array.from({ length: 24 }, (_item, index) =>
    once(`Bill ${String(index)}`, ago(1), 100, index % 3 === 0 ? { accountId: savings } : {}),
  )
  const app = await open(startWith({ holds: { "Main bank": 20_000, Savings: 9_000 }, items: many }))
  const input = checkFor(await app.snapshot(), { accountId: bank, amount: rupees(18_400) })
  const batch = vi.spyOn(env.DB, "batch")
  await app.checkBalance(input)
  const sent = batch.mock.calls.reduce((sum, [statements]) => sum + statements.length, 0)
  batch.mockRestore()
  expect(await app.rows("transactions")).toHaveLength(24)
  expect(sent).toBeLessThanOrEqual(24)
})

describe.each(moneyWorlds)("the real figure of an account on %s", (_, open) => {
  let app: MoneyApp
  const start = async (given: Given) => {
    app = await open(startWith(given))
  }
  const holds = async (id: string) => {
    const { accounts } = await app.snapshot()
    return (accounts.find(({ account }) => account.id === id)?.balance ?? Number.NaN) / 100
  }
  const check = async (id: string, figure: number, said: Said = {}) =>
    app.checkBalance(
      checkFor(await app.snapshot(), { accountId: id, amount: rupees(figure) }, said),
    )
  const rows = async (id: string, figure: number | null) =>
    rowsFor(await app.snapshot(), id, figure === null ? null : rupees(figure)).map(
      ({ name, happened, mustAnswer }) => [name, happened, mustAnswer ? "must" : "may"],
    )
  const lastCheck = async () => (await app.rows("balanceChecks")).at(-1)
  const gap = async () => ((await lastCheck())?.gap ?? Number.NaN) / 100
  const leftOnBill = async () => {
    const [facts] = (await app.snapshot()).cards
    return (facts === undefined ? 0 : (openBill(cardBills(facts, today))?.left ?? 0)) / 100
  }
  const entries = () => app.rows("transactions")
  const resultOf = async (name: string) =>
    (await app.rows("settlements")).find(({ itemId }) => itemId === idOf(name))?.result
  const nextDay = async () => {
    app.clock.today = addDays(today, 1)
    app.clock.now += 86_400_000
    await app.assumeBills()
  }

  beforeEach(() => start({}))

  describe("1 to 3: rent of ₹5,000 was taken as paid two days ago", () => {
    beforeEach(() => start({ holds: { "Main bank": 20_000 }, items: [rent], assumed: ["Rent"] }))

    it("1: is open again when it has not gone out, and is never assumed again", async () => {
      expect(await rows(bank, 25_000)).toEqual([["Rent", true, "must"]])
      await check(bank, 25_000, { answers: { Rent: false } })
      expect([await holds(bank), await gap(), await resultOf("Rent")]).toEqual([
        ...[25_000, 0],
        "reopened",
      ])
      expect(await entries()).toEqual([])
      await nextDay()
      expect([await holds(bank), await resultOf("Rent")]).toEqual([25_000, "reopened"])
    })

    it("2: stays when it has gone out, and the gap is kept", async () => {
      await check(bank, 25_000, { answers: { Rent: true } })
      expect([await holds(bank), await gap()]).toEqual([25_000, 5_000])
      expect(await entries()).toMatchObject([{ assumed: true }])
    })

    it("3: is not asked about when the figure does not speak against it", async () => {
      const were = await entries()
      expect(await rows(bank, 19_700)).toEqual([["Rent", true, "may"]])
      await check(bank, 19_700)
      expect([await holds(bank), await gap()]).toEqual([19_700, -300])
      expect(await entries()).toEqual(were)
    })

    it("refuses to save while it is not answered", async () => {
      expect(await refusal(check(bank, 25_000))).toMatch(/more to answer/)
      expect(await holds(bank)).toBe(20_000)
    })
  })

  describe("4 and 5: electricity of ₹1,200 is due today", () => {
    beforeEach(() => start({ holds: { "Main bank": 20_000 }, items: [electricity] }))

    it("4: is paid when it has gone out, and nothing is assumed tomorrow", async () => {
      expect(await rows(bank, 18_800)).toEqual([["Electricity", false, "must"]])
      await check(bank, 18_800, { answers: { Electricity: true } })
      expect([await holds(bank), await gap(), await resultOf("Electricity")]).toEqual([
        ...[18_800, 0],
        "paid",
      ])
      expect(await entries()).toMatchObject([
        { date: today, beforeCheck: true, assumed: false, amount: rupees(1_200) },
      ])
      await nextDay()
      expect(await holds(bank)).toBe(18_800)
    })

    it("5: is still to come when it has not, and is assumed tomorrow", async () => {
      await check(bank, 18_800, { answers: { Electricity: false } })
      expect([await holds(bank), await gap()]).toEqual([18_800, -1_200])
      await nextDay()
      expect(await holds(bank)).toBe(17_600)
    })
  })

  describe("6 to 8: a salary of ₹80,000", () => {
    it("6: is not counted twice when it was already in, and has the day it was due", async () => {
      await start({ holds: { "Main bank": 5_000 }, items: [salary] })
      expect(await rows(bank, 84_600)).toEqual([["Salary", false, "must"]])
      await check(bank, 84_600, { answers: { Salary: true } })
      expect([await holds(bank), await gap()]).toEqual([84_600, -400])
      expect(await entries()).toMatchObject([{ date: ago(1), kind: "in" }])
    })

    const soon = once("Salary", addDays(today, 2), 80_000, income)
    it("7: came early, and is not on the horizon again", async () => {
      await start({ holds: { "Main bank": 5_000 }, items: [soon] })
      expect(await rows(bank, 85_000)).toEqual([["Salary", false, "must"]])
      await check(bank, 85_000, { answers: { Salary: true } })
      expect([await holds(bank), await gap()]).toEqual([85_000, 0])
      expect(await entries()).toMatchObject([{ date: today, toBeforeCheck: false }])
      expect(await app.rows("settlements")).toMatchObject([
        { date: addDays(today, 2), result: "paid" },
      ])
    })

    it("8: is not mentioned while the figure says nothing of it", async () => {
      await start({ holds: { "Main bank": 5_000 }, items: [soon] })
      expect(await rows(bank, 5_100)).toEqual([])
      await check(bank, 5_100)
      expect([await holds(bank), await gap(), await resultOf("Salary")]).toEqual([
        ...[5_100, 100],
        undefined,
      ])
    })
  })

  describe("9 and 10: the card owes ₹3,500, and its bill of ₹3,000 is open", () => {
    beforeEach(() =>
      start({
        holds: { "Main bank": 20_000, "Everyday card": -3_500 },
        billDue: "2026-12-28",
      }),
    )

    it("9: is paid from the bank when somebody says so", async () => {
      expect(await rows(card, -500)).toEqual([["Everyday card", false, "must"]])
      await check(card, -500, { answers: { "Everyday card": true } })
      expect([await holds(card), await holds(bank), await leftOnBill(), await gap()]).toEqual([
        -500, 17_000, 0, 0,
      ])
    })

    it("10: has less left on it when it was not paid", async () => {
      await check(card, -500, { answers: { "Everyday card": false } })
      expect([await holds(card), await holds(bank), await leftOnBill(), await gap()]).toEqual([
        -500, 20_000, 500, 3_000,
      ])
    })

    it("is asked about at the account that pays it too", async () => {
      expect(await rows(bank, 17_000)).toEqual([["Everyday card", false, "must"]])
      await check(bank, 17_000, { answers: { "Everyday card": true } })
      expect([await holds(card), await holds(bank), await leftOnBill()]).toEqual([-500, 17_000, 0])
    })
  })

  it("11: a card bill taken as paid is open again when it has not gone out", async () => {
    await start({ holds: { "Main bank": 17_000, "Everyday card": 0 }, billDue: ago(2) })
    expect([await holds(bank), await holds(card)]).toEqual([17_000, 0])
    expect(await rows(bank, 20_000)).toEqual([["Everyday card", true, "must"]])
    await check(bank, 20_000, { answers: { "Everyday card": false } })
    expect([await holds(bank), await holds(card), await leftOnBill(), await gap()]).toEqual([
      20_000, -3_000, 3_000, 0,
    ])
    await nextDay()
    expect([await holds(bank), await holds(card)]).toEqual([20_000, -3_000])
  })

  describe("12 and 13: cash shows ₹500 less than nothing", () => {
    const short = { "Main bank": 20_000, Cash: -500 }

    it("12: takes what is missing as the withdrawal, dated the day before", async () => {
      await start({ holds: short })
      await check(bank, 18_000, { withdrawal: true })
      expect([await holds(bank), await holds(cash), await gap()]).toEqual([18_000, 1_500, 0])
      expect(await entries()).toMatchObject([{ kind: "move", date: ago(1), toAccountId: cash }])
    })

    it("12: stores no withdrawal that nobody confirmed", async () => {
      await start({ holds: short })
      await check(bank, 18_000)
      expect([await holds(bank), await holds(cash), await gap()]).toEqual([18_000, -500, -2_000])
      expect(await entries()).toEqual([])
    })

    it("13: offers what is left once the bill of today is out", async () => {
      await start({ holds: short, items: [electricity] })
      await check(bank, 18_000, { answers: { Electricity: true }, withdrawal: true })
      expect([await holds(bank), await holds(cash), await gap()]).toEqual([18_000, 300, 0])
    })

    it("has the day of today when the cash was counted today", async () => {
      await start({ holds: short, checkedOn: { Cash: today } })
      await check(bank, 18_000, { withdrawal: true })
      expect([await holds(bank), await holds(cash)]).toEqual([18_000, 1_500])
      expect(await entries()).toMatchObject([
        { date: today, beforeCheck: true, toBeforeCheck: false },
      ])
    })

    it("is not offered for cash itself, for a card or for a figure that is higher", async () => {
      await start({ holds: { ...short, "Everyday card": -100 } })
      for (const [id, figure] of [
        [cash, -600],
        [card, -900],
        [bank, 21_000],
      ] as const) {
        await expect(check(id, figure, { withdrawal: true })).rejects.toThrow("nothing is offered")
      }
    })
  })

  it("14: a friend who has paid back owes nothing any more", async () => {
    const back = { entryKind: "move", label: "move", accountId: ravi, toAccountId: bank } as const
    await start({
      holds: { "Main bank": 5_000, Ravi: 2_000 },
      items: [once("Ravi pays back", ago(1), 2_000, back)],
    })
    expect(await rows(bank, 7_000)).toEqual([["Ravi pays back", false, "must"]])
    await check(bank, 7_000, { answers: { "Ravi pays back": true } })
    expect([await holds(bank), await holds(ravi), await gap()]).toEqual([7_000, 0, 0])
  })

  describe("whatever is said", () => {
    const toSavings = once("To savings", today, 4_000, {
      ...{ entryKind: "move", label: "move", toAccountId: savings },
    })

    it("asks for the other account that was checked today too", async () => {
      const given = {
        holds: { "Main bank": 20_000, Savings: 50_000 },
        checkedOn: { Savings: today },
        items: [toSavings],
      }
      await start(given)
      const said = { answers: { "To savings": true } }
      await check(bank, 16_000, said)
      expect([await holds(bank), await holds(savings)]).toEqual([16_000, 54_000])
      await start(given)
      await check(bank, 16_000, { ...said, heldByOther: ["To savings"] })
      expect([await holds(bank), await holds(savings)]).toEqual([16_000, 50_000])
    })

    it.each([
      ["the bank first", [bank, 16_000], [savings, 54_000]],
      ["savings first", [savings, 54_000], [bank, 16_000]],
    ] as const)("agrees when both are checked, %s", async (_name, [one, first], [two, second]) => {
      await start({ holds: { "Main bank": 20_000, Savings: 50_000 }, items: [toSavings] })
      await check(one, first, { answers: { "To savings": true } })
      expect(await rows(two, second)).toEqual([])
      await check(two, second)
      expect([await holds(bank), await holds(savings), await gap()]).toEqual([16_000, 54_000, 0])
    })

    it("counts cash without calling anything spending", async () => {
      await start({ holds: { Cash: 500 } })
      await check(cash, 120)
      expect([await holds(cash), await gap()]).toEqual([120, -380])
      expect(await entries()).toEqual([])
      expect((await app.month({})).totals.spending).toBe(0)
    })

    it("changes nothing when the same figure is read again", async () => {
      await start({ holds: { "Main bank": 20_000 }, items: [electricity] })
      await check(bank, 18_800, { answers: { Electricity: true } })
      await check(bank, 18_800)
      expect([await holds(bank), await gap()]).toEqual([18_800, 0])
      expect(await entries()).toHaveLength(1)
    })

    it("stores the same request once", async () => {
      await start({ holds: { "Main bank": 20_000 }, items: [electricity] })
      const amount = rupees(18_800)
      const said = { answers: { Electricity: true } }
      const input = checkFor(await app.snapshot(), { accountId: bank, amount }, said)
      expect((await app.checkBalance(input)).changeId).not.toBeNull()
      expect((await app.checkBalance(input)).changeId).toBeNull()
      expect(await entries()).toHaveLength(1)
    })
  })

  describe("found by the random households", () => {
    const loanPayment = (name: string, startsOn: DateKey, amount: number) =>
      once(name, startsOn, amount, {
        ...{ entryKind: "move", label: "move", toAccountId: loan },
      })
    /** What makes it a loan that is paid back. It costs nothing. */
    const terms = itemRow("Loan payment", {
      ...{ entryKind: "move", label: "loan", toAccountId: loan, rateBps: 0 },
      startsOn: "2027-06-05",
    })

    it("explains all that is missing by the withdrawal, also at the second check of a day", async () => {
      await start({
        holds: { "Main bank": 20_000, Cash: -500 },
        checkedOn: { "Main bank": today },
      })
      await check(bank, 18_000, { withdrawal: true })
      expect([await holds(bank), await holds(cash), await gap()]).toEqual([18_000, 1_500, 0])
    })

    it("takes the last payment of a loan from the bank, though the job has not run", async () => {
      const items = [terms, loanPayment("Last payment", ago(1), 1_000)]
      await start({ holds: { "Main bank": 20_000, "Bike loan": -1_000 }, items })
      expect(await rows(loan, 0)).toEqual([["Last payment", true, "may"]])
      await check(loan, 0)
      await app.assumeBills()
      expect([await holds(loan), await holds(bank), await gap()]).toEqual([0, 19_000, 0])
      expect(await entries()).toMatchObject([{ date: ago(1), assumed: true }])
    })

    it("takes no more for a loan than is left of it, and only when it has gone out", async () => {
      const items = [terms, loanPayment("Last payment", today, 1_000)]
      await start({ holds: { "Main bank": 20_000, "Bike loan": -400 }, items })
      await check(bank, 19_600, { answers: { "Last payment": true } })
      expect([await holds(loan), await holds(bank), await gap()]).toEqual([0, 19_600, 0])
    })

    it("asks about each payment to the same loan for itself", async () => {
      const items = [terms, loanPayment("A", today, 1_000), loanPayment("B", today, 300)]
      await start({ holds: { "Main bank": 20_000, "Bike loan": -1_000 }, items })
      expect(await rows(bank, 19_700)).toEqual([
        ["A", false, "may"],
        ["B", false, "must"],
      ])
      // One after the other they take no more than there is.
      await check(bank, 18_700, { answers: { A: true, B: true } })
      expect([await holds(loan), await gap()]).toEqual([0, -300])
      expect(await entries()).toHaveLength(1)
    })

    it("takes no payment of a day on which nothing was owed, after what is owed is looked at", async () => {
      const items = [terms, loanPayment("Early payment", ago(20), 4_000)]
      await start({
        ...{ holds: { "Main bank": 20_000 }, checkedOn: { "Bike loan": ago(25) }, items },
      })
      await app.saveEntry({
        ...{ id: newId(), version: 0, kind: "move", accountId: loan, toAccountId: bank },
        ...{ amount: rupees(3_000), date: ago(15), note: "", categoryId: null },
        ...{ beforeCheck: false, toBeforeCheck: false },
      })
      const before = await app.snapshot()
      expect(await holds(loan)).toBe(-3_000)
      const was = safeToSpend(before).raw
      await check(loan, -3_000)
      expect(safeToSpend(await app.snapshot()).raw).toBe(was)
      await app.assumeBills()
      expect([await holds(loan), await holds(bank)]).toEqual([-3_000, 20_000])
      expect(await entries()).toHaveLength(1)
    })

    it("takes no payment that was opened again, of a day before which all was paid", async () => {
      const items = [terms, loanPayment("Early payment", ago(20), 3_000)]
      await start({
        ...{ holds: { "Main bank": 20_000, "Bike loan": -3_000 }, items },
        checkedOn: { "Main bank": ago(25), "Bike loan": ago(25) },
      })
      const day = { itemId: idOf("Early payment"), date: ago(20) }
      await app.settle({ ...day, result: "reopened" })
      const move = {
        ...({ version: 0, kind: "move", amount: rupees(3_000), note: "" } as const),
        ...{ categoryId: null, beforeCheck: false, toBeforeCheck: false, notFor: [day.itemId] },
      }
      const paid = { accountId: bank, toAccountId: loan, date: ago(22) }
      const lent = { accountId: loan, toAccountId: bank, date: ago(15) }
      await app.saveEntry({ ...move, id: newId(), ...paid })
      await app.saveEntry({ ...move, id: newId(), ...lent })
      expect(await holds(loan)).toBe(-3_000)
      const was = safeToSpend(await app.snapshot()).raw
      await check(loan, -3_000)
      expect(safeToSpend(await app.snapshot()).raw).toBe(was)
      await app.assumeBills()
      expect([await holds(loan), await holds(bank)]).toEqual([-3_000, 20_000])
    })

    it("keeps two payments that both wait, though one of them takes all that was owed", async () => {
      const items = [
        terms,
        loanPayment("Early payment", ago(20), 3_000),
        loanPayment("Late payment", ago(15), 3_000),
      ]
      await start({
        ...{ holds: { "Main bank": 20_000, "Bike loan": -3_000 }, items },
        checkedOn: { "Main bank": ago(25), "Bike loan": ago(25) },
      })
      await app.settle({ itemId: idOf("Early payment"), date: ago(20), result: "reopened" })
      await app.settle({ itemId: idOf("Late payment"), date: ago(15), result: "reopened" })
      const was = safeToSpend(await app.snapshot()).raw
      // More is owed than the app knew, so both are still to be paid.
      await check(loan, -6_000)
      expect(safeToSpend(await app.snapshot()).raw).toBe(was - rupees(3_000))
    })

    it("does not take a card bill as paid because a transfer to that card was not made", async () => {
      const toCard = once("To the card", ago(4), 3_000, {
        ...{ entryKind: "move", label: "move", toAccountId: card },
      })
      // The bank had ₹20,000 before the transfer. `startWith` leaves room for the bill as well.
      const held = { "Main bank": 14_000 }
      await start({ holds: held, items: [toCard], assumed: ["To the card"], billDue: ago(2) })
      expect([await holds(bank), await holds(card)]).toEqual([17_000, 0])
      await check(bank, 20_000, { answers: { "To the card": false } })
      expect([await holds(bank), await holds(card), await leftOnBill()]).toEqual([
        20_000, -3_000, 3_000,
      ])
      await nextDay()
      expect([await holds(bank), await holds(card)]).toEqual([20_000, -3_000])
    })

    describe.each([true, false])("the same, had the job run before the check or not: %s", (ran) => {
      const move = (name: string, from: string, to: string, startsOn: DateKey, amount: number) =>
        once(name, startsOn, amount, {
          ...{ entryKind: "move", label: "move", accountId: from, toAccountId: to },
        })
      const checkedOn = { "Main bank": ago(9), "Everyday card": ago(9), Savings: ago(9) }
      const startAt = async (given: Given) => {
        await start({ ...given, checkedOn: { ...checkedOn, "Bike loan": ago(9) } })
        if (ran) await app.assumeBills()
      }
      const allHold = async () => {
        await app.assumeBills()
        return Promise.all([bank, card, savings, loan].map(holds))
      }

      it("a transfer that paid the bill still does, as another one was not made", async () => {
        await startAt({
          ...{ holds: { "Main bank": 20_000, Savings: 9_000 }, billDue: ago(5) },
          items: [
            move("From the bank", bank, card, ago(5), 3_000),
            move("From savings", savings, card, ago(1), 3_000),
          ],
        })
        await check(bank, 23_000, { answers: { "From the bank": false } })
        expect(await allHold()).toEqual([23_000, 0, 6_000, 0])
        expect(await entries()).toMatchObject([{ note: "From savings", assumed: true }])
      })

      it("a transfer that waits is not taken as made, as the bill was not paid", async () => {
        await startAt({
          ...{ holds: { "Main bank": 20_000, Savings: 9_000 }, billDue: ago(5) },
          items: [move("From savings", savings, card, ago(2), 3_000)],
        })
        await check(bank, 23_000, { answers: { "Everyday card": false } })
        expect(await allHold()).toEqual([23_000, -3_000, 9_000, 0])
        expect(await leftOnBill()).toBe(3_000)
      })

      it("a payment of a loan takes what it took, as another one was not made", async () => {
        await startAt({
          holds: { "Main bank": 20_000, Savings: 9_000, "Bike loan": -1_500 },
          items: [
            terms,
            move("From the bank", bank, loan, ago(3), 1_000),
            move("From savings", savings, loan, ago(1), 1_000),
          ],
        })
        await check(bank, 20_000, { answers: { "From the bank": false } })
        expect(await allHold()).toEqual([20_000, 0, 8_500, -1_000])
      })

      it("a payment of a loan takes no more than is left with the interest that it saves", async () => {
        const rule = { repeats: "month", every: 1, day: 25 } as const
        const monthly = { rule, startsOn: today, amount: rupees(800), rateBps: 1_200 }
        await start({
          holds: { "Main bank": 20_000, Savings: 9_000, "Bike loan": -1_000 },
          checkedOn: { ...checkedOn, "Bike loan": "2026-11-25" },
          items: [{ ...terms, ...monthly }, move("From savings", savings, loan, ago(1), 500)],
        })
        await app.settle({ itemId: terms.id, date: today, result: "paid" })
        if (ran) await app.assumeBills()
        await check(bank, 19_200)
        expect(await allHold()).toEqual([19_200, 0, 9_000 - 207.92, 0])
      })

      describe("a goal that more was taken out of than it held", () => {
        const [bike] = [idOf("Bike")]
        const goals = [goalRow("Bike", { opening: rupees(1_000) })]
        const forBike = (name: string, day: DateKey, amount: number) =>
          once(name, day, amount, { accountId: savings, goalId: bike })
        const byBike = (name: string, day: DateKey, amount: number) => ({
          ...move(name, bank, savings, day, amount),
          goalId: bike,
        })
        const inGoals = async () => {
          await app.assumeBills()
          const { goals, setAside } = await app.lists()
          return [goals[0]?.holds, setAside.free, setAside.over].map((one) => (one ?? 0) / 100)
        }
        const holds = { "Main bank": 20_000, Savings: 9_000 }

        it("holds what it held, as the payment was not made", async () => {
          await startAt({ holds, goals, items: [forBike("Helmet", ago(2), 4_000)] })
          const { changeId } = await check(savings, 9_000, { answers: { Helmet: false } })
          expect(await inGoals()).toEqual([1_000, 8_000, 0])
          await app.undo({ changeId })
          expect(await inGoals()).toEqual([0, 5_000, 0])
        })

        it("pays for the next one, as the first was not made", async () => {
          const items = [forBike("Helmet", ago(3), 4_000), forBike("Lock", ago(2), 700)]
          await startAt({ holds, goals, items })
          const { changeId } = await check(savings, 8_300, {
            answers: { Helmet: false, Lock: true },
          })
          expect(await inGoals()).toEqual([300, 8_000, 0])
          await app.undo({ changeId })
          expect(await inGoals()).toEqual([0, 4_300, 0])
        })

        it("holds what was put by since as well, as the payment was not made", async () => {
          const items = [forBike("Helmet", ago(3), 4_000), byBike("Put by", ago(1), 2_000)]
          await startAt({ holds, goals, items })
          await check(savings, 11_000, { answers: { Helmet: false } })
          expect(await inGoals()).toEqual([3_000, 8_000, 0])
        })

        it("is still short, as what somebody says was put by covers that first", async () => {
          const items = [
            forBike("Helmet", ago(1), 4_000),
            { ...once("Gift", ago(2), 2_000, { ...income, accountId: savings }), goalId: bike },
          ]
          await startAt({ holds, goals, items })
          await check(savings, 7_000, { answers: { Gift: true, Helmet: true } })
          expect(await inGoals()).toEqual([0, 7_000, 0])
          expect((await app.lists()).goals).toMatchObject([{ short: rupees(1_000) }])
        })
      })

      it("a payment that found nothing to pay takes nothing, as the one before was not made", async () => {
        await startAt({
          holds: { "Main bank": 20_000, Savings: 9_000, "Bike loan": -1_000 },
          items: [
            terms,
            move("From the bank", bank, loan, ago(1), 1_000),
            move("From savings", savings, loan, ago(1), 1_000),
          ],
        })
        const { changeId } = await check(bank, 20_000, { answers: { "From the bank": false } })
        expect(await allHold()).toEqual([20_000, 0, 9_000, -1_000])
        await app.undo({ changeId })
        expect(await allHold()).toEqual([19_000, 0, 9_000, 0])
      })

      it.each([ago(1), ago(3)])(
        "payments of days that a look at the loan had, on %s",
        async (day) => {
          await start({
            holds: { "Main bank": 20_000, Savings: 9_000, "Bike loan": -1_000 },
            checkedOn: { ...checkedOn, "Bike loan": today },
            items: [
              terms,
              move("From the bank", bank, loan, day, 1_000),
              move("From savings", savings, loan, ago(1), 1_000),
            ],
          })
          await app.assumeBills()
          const once = await Promise.all([bank, card, savings, loan].map(holds))
          // Whatever time has settled by now is settled in one go.
          expect(await allHold()).toEqual(once)
          expect(once).toEqual([19_000, 0, 8_000, -1_000])
        },
      )

      it("a payment that somebody said is not paid yet still waits, as another one was not made", async () => {
        const waits = { result: "reopened", transactionId: null } as const
        await startAt({
          holds: { "Main bank": 20_000, Savings: 9_000, "Bike loan": -1_000 },
          items: [
            terms,
            move("From the bank", bank, loan, ago(1), 1_000),
            move("From savings", savings, loan, ago(1), 1_000),
          ],
          settlements: [settlementRow("From savings", ago(1), waits)],
        })
        await check(bank, 20_000, { answers: { "From the bank": false } })
        expect(await allHold()).toEqual([20_000, 0, 9_000, -1_000])
        const { items } = await app.snapshot()
        const saved = items.find(({ item }) => item.name === "From savings")
        expect(saved?.settlements).toMatchObject([waits])
      })

      it("a payment of a loan takes nothing for a transfer from it that waits", async () => {
        await startAt({
          ...{ billDue: ago(5) },
          holds: { "Main bank": 20_000, Savings: 9_000, "Bike loan": -500 },
          items: [
            terms,
            move("From the loan", loan, card, ago(1), 3_000),
            move("From savings", savings, loan, ago(1), 1_000),
          ],
        })
        await check(bank, 23_000, { answers: { "Everyday card": false } })
        expect(await allHold()).toEqual([23_000, -3_000, 8_500, 0])
      })
    })
  })

  it.each([
    [3_000, 17_000, 0],
    [2_000, 18_000, 1_000],
  ])("a transfer of ₹%d that was made is the payment the app assumed", async (made, left, more) => {
    // Its day was opened again, and then the app took the whole bill as paid on the 17th.
    const toCard = once("To the card", ago(10), made, {
      ...{ entryKind: "move", label: "move", toAccountId: card },
    })
    await start({
      ...{ holds: { "Main bank": 17_000 }, items: [toCard], billDue: ago(8) },
      checkedOn: { "Main bank": ago(15), "Everyday card": ago(15) },
      settlements: [
        settlementRow("To the card", ago(10), { result: "reopened", transactionId: null }),
      ],
    })
    expect([await holds(bank), await holds(card)]).toEqual([17_000, 0])
    expect(await rows(card, 0)).toEqual([["To the card", false, "may"]])
    await check(card, 0, { answers: { "To the card": true } })
    expect([await holds(bank), await holds(card), await gap()]).toEqual([left, 0, more])
    expect(await entries()).toMatchObject([{ amount: rupees(made), assumed: false }])
  })

  it("does not take a later bill as paid because an older payment was less than assumed", async () => {
    // The app took ₹3,000 as paid by the main bank on 17 November. It was a transfer of ₹2,000.
    const toCard = once("To the card", "2026-11-14", 2_000, {
      ...{ entryKind: "move", label: "move", toAccountId: card },
    })
    const checkedOn = { "Main bank": ago(54), "Everyday card": ago(54), Savings: ago(54) }
    const given = startWith({
      ...{ holds: { "Main bank": 20_000, "Everyday card": -3_000, Savings: 9_000 }, checkedOn },
      items: [toCard],
      settlements: [
        settlementRow("To the card", "2026-11-14", { result: "reopened", transactionId: null }),
      ],
    })
    const november = { statementDate: "2026-11-10", dueDate: "2026-11-17" } as const
    app = await open({
      ...given,
      // Savings pay the card since.
      accounts: (given.accounts ?? []).map((one) =>
        one.id === card ? { ...one, statementDay: 10, dueDay: 17, paidFromId: savings } : one,
      ),
      cardStatements: [billRow("Everyday card", { ...november, paidFromId: bank })],
    })
    const all = async () => [await holds(bank), await holds(card), await holds(savings)]
    expect(await all()).toEqual([17_000, 0, 9_000])
    await check(card, -1_000, { answers: { "To the card": true } })
    expect(await all()).toEqual([18_000, -1_000, 9_000])
    expect([await gap(), await leftOnBill()]).toEqual([0, 1_000])
    await nextDay()
    expect(await all()).toEqual([18_000, -1_000, 9_000])
  })

  it("leaves a card bill paid when all that was on it was not bought after all", async () => {
    // ₹3,000 for films on the 20th, a statement on the 21st, and its payment on the 23rd.
    const films = once("Films", ago(5), 3_000, { accountId: card, label: "subscription" })
    const given = startWith({
      ...{ holds: { "Main bank": 20_000 }, items: [films], assumed: ["Films"] },
      checkedOn: { "Main bank": ago(15), "Everyday card": ago(15) },
    })
    app = await open({
      ...given,
      balanceChecks: (given.balanceChecks ?? []).map((one) =>
        one.accountId === card ? { ...one, amount: 0 } : one,
      ),
      accounts: (given.accounts ?? []).map((one) =>
        one.id === card ? { ...one, statementDay: 21, dueDay: 23 } : one,
      ),
    })
    expect([await holds(bank), await holds(card)]).toEqual([17_000, 0])
    await check(card, 0, { answers: { Films: false } })
    expect([await holds(bank), await holds(card)]).toEqual([17_000, 0])
  })

  describe("is taken back as a whole", () => {
    it.each<[string, Given, string, number, Said]>([
      [
        "with a date that was opened again",
        { holds: { "Main bank": 20_000 }, items: [rent], assumed: ["Rent"] },
        ...([bank, 25_000, { answers: { Rent: false } }] as const),
      ],
      [
        "with a bill and a withdrawal",
        { holds: { "Main bank": 20_000, Cash: -500 }, items: [electricity] },
        ...([bank, 18_000, { answers: { Electricity: true }, withdrawal: true }] as const),
      ],
      [
        "with a card bill that was opened again",
        { holds: { "Main bank": 17_000 }, billDue: ago(2) },
        ...([bank, 20_000, { answers: { "Everyday card": false } }] as const),
      ],
      [
        "with a card bill that was paid",
        { holds: { "Main bank": 20_000, "Everyday card": -3_500 }, billDue: "2026-12-28" },
        ...([card, -500, { answers: { "Everyday card": true } }] as const),
      ],
      ["on its own", { holds: { "Main bank": 20_000 } }, bank, 90, {}],
      ["for cash", { holds: { Cash: 700 } }, cash, 90, {}],
    ])("%s", async (_name, given, id, figure, said) => {
      await start(given)
      const before = await app.snapshot()
      const checks = await app.rows("balanceChecks")
      const { changeId } = await check(id, figure, said)
      await app.undo({ changeId })
      const after = await app.snapshot()
      expect(after.accounts).toEqual(before.accounts)
      expect(after.items.map(({ settlements }) => settlements.length)).toEqual(
        before.items.map(({ settlements }) => settlements.length),
      )
      expect(await app.rows("balanceChecks")).toHaveLength(checks.length)
      expect(await leftOnBill()).toBe(
        given.billDue !== undefined && given.billDue >= today ? 3_000 : 0,
      )
    })

    it("also when the account was checked again since", async () => {
      await start({ holds: { "Main bank": 20_000 } })
      const { changeId } = await check(bank, 18_000)
      app.clock.now += 1_000
      await check(bank, 17_000)
      await app.undo({ changeId })
      expect(await holds(bank)).toBe(17_000)
    })
  })

  describe("refuses what the screen could not know", () => {
    const input = async (figure: number, said: Said = {}) =>
      checkFor(await app.snapshot(), { accountId: bank, amount: rupees(figure) }, said)

    it("over midnight, when the bill of the day before is taken as paid", async () => {
      await start({ holds: { "Main bank": 20_000 }, items: [electricity] })
      const asked = await input(20_000)
      app.clock.today = addDays(today, 1)
      expect(await refusal(app.checkBalance(asked))).toMatch(/has changed/)
      // The job has not run yet, and still the sheet asks about it.
      expect(await rows(bank, 20_000)).toEqual([["Electricity", true, "must"]])
    })

    it("when a bill was paid on another device in the meantime", async () => {
      await start({ holds: { "Main bank": 20_000 }, items: [electricity] })
      const asked = await input(18_800, { answers: { Electricity: true } })
      await app.settle({ itemId: idOf("Electricity"), date: today, result: "paid" })
      expect(await refusal(app.checkBalance(asked))).toMatch(/has changed/)
      expect(await entries()).toHaveLength(1)
    })

    // The bill may then have to be answered, and nobody has said a word about it.
    it("when money came in on another device in the meantime", async () => {
      await start({ holds: { "Main bank": 20_000 }, items: [electricity] })
      const asked = await input(20_000)
      await app.saveEntry({
        ...{ id: newId(), version: 0, kind: "in", accountId: bank, toAccountId: null },
        ...{ amount: rupees(1_200), date: today, note: "", categoryId: categoryOf("Salary").id },
        ...{ beforeCheck: false, toBeforeCheck: false },
      })
      expect(await refusal(app.checkBalance(asked))).toMatch(/has changed/)
      expect(await rows(bank, 20_000)).toEqual([["Electricity", false, "must"]])
      expect(await holds(bank)).toBe(21_200)
    })

    it("when a bill leaves another account than it did", async () => {
      await start({
        holds: { "Main bank": 20_000, Savings: 10_000, "Everyday card": -3_000 },
        billDue: "2027-01-08",
      })
      const said = { answers: { "Everyday card": true } }
      const asked = checkFor(await app.snapshot(), { accountId: card, amount: 0 }, said)
      const { id, version, name, typeId, behaviour, colour } = await app.account("Everyday card")
      await app.saveAccount({
        ...{ id, version, name, typeId, behaviour, colour, opening: null },
        details: { statementDay: 10, dueDay: 8, paidFromId: savings },
      })
      expect(await refusal(app.checkBalance(asked))).toMatch(/has changed/)
      expect([await holds(bank), await holds(savings)]).toEqual([20_000, 10_000])
    })

    it("when a transfer goes the other way round than it did", async () => {
      const transfer = once("Transfer", today, 1_000, {
        ...{ entryKind: "move", label: "move", toAccountId: savings },
      })
      await start({ holds: { "Main bank": 20_000, Savings: 8_000 }, items: [transfer] })
      const asked = await input(19_000, { answers: { Transfer: true } })
      const { id, version, name, amount, categoryId, startsOn } = transfer
      await app.saveItem({
        ...{ id, version, name, amount, categoryId, startsOn, rule: { repeats: "once" } },
        ...{ entryKind: "move", label: "move", accountId: savings, toAccountId: bank },
        ...{ isMainIncome: false, trialEnds: null, tracksUse: false, cancelUrl: null },
      })
      expect(await refusal(app.checkBalance(asked))).toMatch(/has changed/)
      expect([await holds(bank), await holds(savings)]).toEqual([20_000, 8_000])
    })

    it("a closed account, and somebody else's", async () => {
      const asked = await input(20)
      expect(await refusal(app.checkBalance({ ...asked, accountId: ravi }))).toMatch(
        /not an account/,
      )
    })
  })
})
