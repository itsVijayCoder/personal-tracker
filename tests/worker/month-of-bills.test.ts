import { env } from "cloudflare:workers"
import { beforeAll, expect, it, vi } from "vitest"
import type * as z from "zod"
import { type EntryInput, moneyContracts } from "../../src/modules/money/domain"
import {
  type ItemInput,
  openOccurrences,
  safeToSpend,
  timelineContracts,
} from "../../src/modules/timeline/domain"
import { lookAfterEverything } from "../../src/server/jobs"
import type { Contract } from "../../src/shared/contract"
import { addDays, type DateKey } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import { containerAt, forgetEverybody, Phone } from "./phone"
import { inD1 } from "./money-worlds"
import { categoryOf, startCategories, startTypes, typeOf } from "../fixtures/lists"

/*
 * One month as its owner lives it, from Christmas Day 2026 on: every request goes through its route,
 * and the scheduled run comes when Cloudflare would start it. All amounts are worked out by hand.
 *
 *   the bank has ₹50,000, and ₹1,000 is owed on the card, whose bill is made on the 5th and due on
 *   the 25th. Rent of ₹22,000 on the 1st, films of ₹649 on the 3rd with the card, insurance of
 *   ₹12,000 once a year on 10 January, and a salary of ₹80,000 on the last day of each month.
 */

const [bank, card, rent, films, insurance, salary] = Array.from({ length: 6 }, newId) as [
  ...[string, string, string],
  ...[string, string, string],
]
const names = new Map([
  ...([
    [bank, "bank"],
    [card, "card"],
    [rent, "rent"],
    [films, "films"],
  ] as const),
  ...([
    [insurance, "insurance"],
    [salary, "salary"],
  ] as const),
])

/** What each account has at nine in the morning, from this day on. What is owed is below zero. */
const mornings: [DateKey, { bank: number; card: number }, string][] = [
  ["2026-12-26", { bank: 50_000, card: -1_000 }, "nothing has happened"],
  ["2026-12-29", { bank: 50_000, card: -3_500 }, "groceries for 2,500 with the card"],
  ["2026-12-31", { bank: 49_650, card: -3_500 }, "lunch for 350"],
  // The salary was due yesterday. It is not there, so nobody counts it.
  ["2027-01-01", { bank: 49_650, card: -3_500 }, "no salary"],
  ["2027-01-02", { bank: 27_650, card: -3_500 }, "the rent"],
  ["2027-01-04", { bank: 27_650, card: -4_149 }, "films for 649"],
  ["2027-01-06", { bank: 107_650, card: -4_149 }, "the salary, five days late"],
  ["2027-01-08", { bank: 107_650, card: -5_049 }, "dinner for 900, for the next bill"],
  ["2027-01-09", { bank: 107_650, card: -5_299 }, "a fee of 250 that only the statement knew"],
  ["2027-01-11", { bank: 95_650, card: -5_299 }, "the insurance"],
  ["2027-01-16", { bank: 93_650, card: -3_299 }, "2,000 of the bill of the card"],
  ["2027-01-23", { bank: 91_251, card: -900 }, "the other 2,399 of it"],
]
/** The month in parts that follow each other. */
const parts: [DateKey, DateKey][] = [
  ["2026-12-26", "2027-01-03"],
  ["2027-01-04", "2027-01-11"],
  ["2027-01-12", "2027-01-19"],
  ["2027-01-20", "2027-01-27"],
]

let phone: Phone
/** So many minutes after midnight in India, which is five and a half hours before UTC. */
const inIndia = (day: DateKey, minutes: number) =>
  Date.parse(`${day}T00:00:00Z`) + (minutes - 330) * 60_000

async function send<I extends z.ZodType, O>(contract: Contract<I, O>, input: z.input<I>) {
  const { status, body } = await phone.send(contract, input)
  expect({ path: contract.path, status, wrong: body.detail ?? body.message }).toEqual({
    ...{ path: contract.path, status: 200, wrong: undefined },
  })
  return body
}
const entry = (change: Partial<EntryInput>): EntryInput => ({
  ...{ id: newId(), version: 0, kind: "out", accountId: bank, toAccountId: null, note: "" },
  ...{ amount: 1, date: "2026-12-25", categoryId: categoryOf("Food").id },
  ...{ beforeCheck: false, toBeforeCheck: false },
  ...change,
})
const toCard = { kind: "move", toAccountId: card, categoryId: null } as const
const bill = { cardId: card, statementDate: "2027-01-05" } as const
const item = (change: Partial<ItemInput>): ItemInput => ({
  ...{ id: newId(), version: 0, entryKind: "out", label: "bill", name: "", amount: 1 },
  ...{ accountId: bank, toAccountId: null, categoryId: categoryOf("Bills").id },
  ...{ rule: { repeats: "month", every: 1, day: 1 }, startsOn: "2027-01-01" },
  ...{ isMainIncome: false, trialEnds: null, tracksUse: false, cancelUrl: null },
  ...change,
})
/** What the owner does after looking at the app in the morning. */
const does: Partial<Record<DateKey, () => Promise<unknown>>> = {
  "2026-12-28": () =>
    send(
      moneyContracts.saveEntry,
      entry({ accountId: card, amount: 2_500_00, date: "2026-12-28", note: "Groceries" }),
    ),
  "2026-12-30": () =>
    send(moneyContracts.saveEntry, entry({ amount: 350_00, date: "2026-12-30", note: "Lunch" })),
  "2027-01-05": () =>
    send(timelineContracts.settle, {
      ...{ itemId: salary, date: "2026-12-31", result: "paid" },
      entry: entry({
        ...{ kind: "in", amount: 80_000_00, date: "2027-01-05", note: "Salary" },
        categoryId: categoryOf("Salary").id,
      }),
    }),
  "2027-01-07": () =>
    send(
      moneyContracts.saveEntry,
      entry({ accountId: card, amount: 900_00, date: "2027-01-07", note: "Dinner" }),
    ),
  "2027-01-08": () =>
    send(moneyContracts.confirmStatement, {
      ...{ accountId: card, statementDate: bill.statementDate, nextBill: [] },
      amount: 4_399_00,
    }),
  "2027-01-15": () =>
    send(moneyContracts.payBill, {
      ...{ ...bill, whole: false },
      entry: entry({ ...toCard, amount: 2_000_00, date: "2027-01-15" }),
    }),
  "2027-01-22": () =>
    send(moneyContracts.payBill, {
      ...{ ...bill, whole: true },
      entry: entry({ ...toCard, amount: 2_399_00, date: "2027-01-22" }),
    }),
}

beforeAll(async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
  await inD1({ accountTypes: startTypes, categories: startCategories })
  await forgetEverybody()
  phone = await Phone.new()
  await phone.setUp()
  const account = { version: 0, colour: "ink" } as const
  await send(moneyContracts.saveAccount, {
    ...{ ...account, id: bank, name: "Main bank", opening: 50_000_00 },
    ...{ typeId: typeOf("Bank account").id, behaviour: "spend", details: { counts: true } },
  })
  await send(moneyContracts.saveAccount, {
    ...{ ...account, id: card, name: "Everyday card", opening: 1_000_00 },
    ...{ typeId: typeOf("Credit card").id, behaviour: "card" },
    details: { statementDay: 5, dueDay: 25, paidFromId: bank, limit: null, billed: 0 },
  })
  await send(timelineContracts.saveItem, item({ id: rent, name: "Rent", amount: 22_000_00 }))
  await send(
    timelineContracts.saveItem,
    item({
      ...{ id: films, name: "Films", label: "subscription", amount: 649_00, accountId: card },
      ...{ rule: { repeats: "month", every: 1, day: 3 }, startsOn: "2027-01-03" },
      tracksUse: true,
    }),
  )
  await send(
    timelineContracts.saveItem,
    item({
      ...{ id: insurance, name: "Insurance", amount: 12_000_00 },
      ...{ rule: { repeats: "year", every: 1, day: 10 }, startsOn: "2027-01-10" },
    }),
  )
  await send(
    timelineContracts.saveItem,
    item({
      ...{ id: salary, name: "Salary", entryKind: "in", label: "income", amount: 80_000_00 },
      ...{ rule: { repeats: "month", every: 1, day: 31 }, startsOn: "2026-12-31" },
      ...{ categoryId: categoryOf("Salary").id, isMainIncome: true },
    }),
  )
})

/** The runs of a day around midnight, before and after somebody looks at nine. */
const early = [0, 30]
const late = [23 * 60 + 30]

const storedBills = async () =>
  (
    await env.DB.prepare(
      `SELECT statement_date, due_date, bill.amount / 100 AS amount, confirmed, reopened,
         paid.amount / 100 AS last_payment, paid.assumed
       FROM card_statements AS bill LEFT JOIN transactions AS paid ON paid.id = bill.transaction_id`,
    ).all()
  ).results
const saved = () => env.DB.prepare("SELECT revision FROM data_state").first()

it.each(parts)("has the balances worked out by hand from %s to %s", async (first, last) => {
  for (let day = first; day <= last; day = addDays(day, 1)) {
    const run = async (minutes: readonly number[]) => {
      for (const minute of minutes) await lookAfterEverything(containerAt(inIndia(day, minute)))
    }
    await run(early)
    phone.now = inIndia(day, 9 * 60)
    expect((await phone.unlock()).status).toBe(200)

    const lists = await send(moneyContracts.lists, {})
    const { today } = await send(timelineContracts.moneySnapshot, {})
    const accounts = Object.fromEntries(
      lists.accounts.map(({ id, balance }) => [names.get(id) ?? id, balance / 100] as const),
    )
    const [from, expected, because] = mornings.findLast(([since]) => since <= day) ?? ["", {}, ""]
    expect({ today, ...accounts, because }).toEqual({ today: day, ...expected, because })
    // The bill of the card is there when its day has ended, before anybody looks at it.
    if (from === "2027-01-06") {
      expect(await storedBills()).toMatchObject([{ amount: 4_149, confirmed: 0 }])
    }

    await does[day]?.()
    const before = await saved()
    await run(late)
    // The day is not over in India, whatever it is elsewhere.
    expect(await saved(), `the evening of ${day}`).toEqual(before)
  }
})

it("ends the month with each bill settled once", async () => {
  const snapshot = await send(timelineContracts.moneySnapshot, {})
  // Paid once each, and the next date is open again.
  const open = snapshot.items.map((state) => [
    names.get(state.item.id),
    openOccurrences(state, snapshot.today, "2027-02-28").map(({ due }) => due),
  ])
  expect(Object.fromEntries(open)).toEqual({
    ...{ rent: ["2027-02-01"], films: ["2027-02-03"], insurance: [] },
    salary: ["2027-01-31", "2027-02-28"],
  })
  // What the bank has, without the cushion of ₹10,000 and the dinner that is owed on the card.
  // Nothing else is due before payday.
  expect(safeToSpend(snapshot).amount).toBe((91_251 - 10_000 - 900) * 100)
  const { results: settled } = await env.DB.prepare(
    `SELECT items.name, settlements.date, settlements.result, transactions.amount / 100 AS paid,
       transactions.date AS paid_on, transactions.assumed
     FROM settlements JOIN items ON items.id = settlements.item_id JOIN transactions ON transactions.id = settlements.transaction_id
     ORDER BY settlements.date`,
  ).all()
  expect(settled).toEqual([
    {
      ...{ name: "Salary", date: "2026-12-31", result: "paid", paid: 80_000 },
      ...{ paid_on: "2027-01-05", assumed: 0 },
    },
    {
      ...{ name: "Rent", date: "2027-01-01", result: "paid", paid: 22_000 },
      ...{ paid_on: "2027-01-01", assumed: 1 },
    },
    {
      ...{ name: "Films", date: "2027-01-03", result: "paid", paid: 649 },
      ...{ paid_on: "2027-01-03", assumed: 1 },
    },
    {
      ...{ name: "Insurance", date: "2027-01-10", result: "paid", paid: 12_000 },
      ...{ paid_on: "2027-01-10", assumed: 1 },
    },
  ])
  expect(await storedBills()).toEqual([
    {
      ...{ statement_date: "2027-01-05", due_date: "2027-01-25", amount: 4_399, confirmed: 1 },
      ...{ reopened: 0, last_payment: 2_399, assumed: 0 },
    },
  ])
  // Lunch, groceries, dinner, the salary, two payments of the card, and three that were assumed.
  expect(await env.DB.prepare("SELECT count(*) AS entries FROM transactions").first()).toEqual({
    entries: 9,
  })
})
