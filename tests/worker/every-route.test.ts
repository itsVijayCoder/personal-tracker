import { env } from "cloudflare:workers"
import { beforeAll, expect, it, vi } from "vitest"
import { ownTables } from "../../src/modules/settings/domain"
import { cardBills, moneyContracts } from "../../src/modules/money/domain"
import { timelineContracts } from "../../src/modules/timeline/domain"
import { routes } from "../../src/server/app"
import { makeContainer, makeStores } from "../../src/server/container"
import { newId } from "../../src/shared/id"
import type { Contract } from "../../src/shared/contract"
import { categoryOf, idOf, typeOf } from "../fixtures/lists"
import { checkFor } from "../helpers/check-balance"
import type * as z from "zod"
import { Phone } from "./phone"
import { entryBack, openTenYears, tenYears } from "./ten-years"
import { watchD1 } from "./watch-d1"

/*
 * Every route on ten years of ten entries a day, inside the limits of docs/engineering/data.md. The
 * routes of access are not here: what they read does not grow.
 */

/** Our own ceiling. The free plan stops a request at 50. */
const ceiling = 20
/** No answer is larger, in KB, but a page of a copy, which holds 400 whole rows. */
const answerSize = 60

const { DB, sent, rowsRead } = watchD1()
const bank = idOf("Main bank")
const card = idOf("Everyday card")
const food = categoryOf("Food").id
const today = "2026-12-25"
const bill = { cardId: card, statementDate: "2026-12-20" }
const entry = (kind: "out" | "move", more: object = {}) => ({
  ...{ id: newId(), version: 0, kind, accountId: bank, toAccountId: null, amount: 250_00 },
  ...{ date: today, note: "", categoryId: food, beforeCheck: false, toBeforeCheck: false, ...more },
})
const [made, person, account, category, type, item, goal] = Array.from({ length: 7 }, newId) as [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
]

/** Unlocked, on the Worker's own container, whose database is watched. */
let phone: Phone
/** Of the last change, for Undo. */
let changeId: string | null = null

const lists = async () => (await phone.send(moneyContracts.lists, {})).body
/** The version that a row has by now. */
const seen = async (id: string) => {
  const { accounts, categories, types, goals } = await lists()
  const row = [...accounts, ...categories, ...types, ...goals].find((one) => one.id === id)
  return { id, version: row?.version }
}
const ownAccount = {
  ...{ id: account, version: 0, name: "Wallet", typeId: typeOf("Cash").id, behaviour: "spend" },
  ...{ colour: "teal", opening: 0, details: { counts: true } },
}
const ownLoan = {
  ...{ id: newId(), version: 0, name: "Card balance", typeId: typeOf("Loan").id },
  ...{ behaviour: "loan", colour: "ink", opening: 0 },
  details: { rateBps: 1_400, payment: 1_00, paymentDay: 7, paidFromId: bank },
}
const ownType = { id: type, version: 0, name: "Meal card", icon: "food", behaviour: "spend" }
const ownCategory = {
  ...{ id: category, version: 0, kind: "out", name: "Pets", icon: "pet", budget: 500_00 },
  smaller: Array.from({ length: 10 }, (_, index) => ({ id: newId(), name: `Pet ${index}` })),
}
const ownItem = {
  ...{ id: item, version: 0, entryKind: "out", label: "subscription", name: "Films" },
  ...{ accountId: bank, toAccountId: null, amount: 250_00, categoryId: food, startsOn: today },
  ...{ rule: { repeats: "month", every: 1, day: 25 }, isMainIncome: false },
  ...{ trialEnds: null, tracksUse: true, cancelUrl: null },
}
const ownGoal = { id: goal, version: 0, name: "Trip", target: 9_000_00, monthly: null, opening: 0 }
/** Of those that all the years were saved for. */
const first = idOf("Goal 0")
const nextBill: string[] = []

type AnyContract = Contract<z.ZodType, object>

interface Try {
  input: () => object | Promise<object>
  /** How many rows it may read, where that is not little. */
  rows?: number
}
/** One request at least for each route, in an order in which each finds what it needs. */
const tries: [string, Try][] = [
  ["GET /api/home", { input: () => ({}), rows: 3_000 }],
  ["GET /api/timeline/money-snapshot", { input: () => ({}), rows: 3_000 }],
  ["GET /api/money/lists", { input: () => ({}), rows: 3_000 }],
  ["GET /api/money/often-bought", { input: () => ({}), rows: 3_000 }],
  ["GET /api/money/month", { input: () => ({}), rows: 6_000 }],
  ["GET /api/money/history", { input: () => ({ months: 6 }), rows: 8_000 }],
  ["GET /api/money/history", { input: () => ({ months: 12 }), rows: 12_000 }],
  ["GET /api/money/account", { input: () => ({ id: bank }), rows: 8_000 }],
  ["GET /api/money/account", { input: () => ({ id: card }), rows: 8_000 }],
  ["GET /api/money/category", { input: () => ({ id: food }), rows: 8_000 }],
  ["GET /api/money/entries", { input: () => ({}) }],
  // A word can be anywhere, so a search looks at every entry, and here each one is found: its account
  // and its two categories are read for the count.
  ["GET /api/money/entries", { input: () => ({ search: "tea" }), rows: tenYears * 4.1 }],
  ["GET /api/money/entry", { input: () => ({ id: entryBack(7) }) }],
  ["GET /api/money/late-charges", { input: () => bill, rows: 3_000 }],
  ["GET /api/settings/get", { input: () => ({}) }],

  ["POST /api/settings/save", { input: () => ({ key: "sky", value: "sea" }) }],
  ["POST /api/settings/undo", { input: () => ({ changeId }) }],
  ["POST /api/money/save-entry", { input: () => entry("out", { id: made }), rows: 6_000 }],
  ["POST /api/money/remove-entry", { input: () => ({ id: made, version: 1 }), rows: 6_000 }],
  ["POST /api/settings/undo", { input: () => ({ changeId }), rows: 6_000 }],
  ["POST /api/money/save-person", { input: () => ({ id: person, name: "Ravi" }), rows: 3_000 }],
  [
    "POST /api/money/save-entry",
    { input: () => entry("move", { toAccountId: person, categoryId: null }), rows: 6_000 },
  ],
  [
    "POST /api/money/settle-person",
    {
      input: () => ({
        ...{ id: newId(), personId: person, balance: 250_00, categoryId: food, ends: [] },
      }),
      rows: 6_000,
    },
  ],
  [
    "POST /api/money/move-to-loan",
    {
      input: () => ({
        ...{ id: newId(), cardId: card, loanId: ownLoan.id, amount: 1_00, newLoan: ownLoan },
      }),
      rows: 6_000,
    },
  ],
  [
    "POST /api/money/save-loan-plan",
    {
      input: () => ({
        ...{ loanId: ownLoan.id, was: 1_00, now: 2_00, payerId: bank, from: "2027-01-07" },
      }),
      rows: 3_000,
    },
  ],
  [
    // It has been paid off in the meantime.
    "POST /api/money/save-entry",
    {
      input: () => entry("move", { toAccountId: ownLoan.id, categoryId: null, amount: 1_00 }),
      rows: 6_000,
    },
  ],
  [
    "POST /api/money/end-loan-payment",
    { input: () => ({ loanId: ownLoan.id, amount: 2_00, to: null }), rows: 3_000 },
  ],
  ["POST /api/money/save-type", { input: () => ownType, rows: 3_000 }],
  ["POST /api/money/remove-type", { input: () => seen(type), rows: 3_000 }],
  ["POST /api/money/save-category", { input: () => ownCategory, rows: 3_000 }],
  [
    "POST /api/money/save-budget",
    {
      input: () => ({
        month: { was: null, now: 9_000_00 },
        categories: [{ id: food, was: null, now: 900_00 }],
      }),
      rows: 3_000,
    },
  ],
  ["POST /api/money/save-goal", { input: () => ownGoal, rows: 3_000 }],
  ["POST /api/money/end-goal", { input: () => seen(first), rows: 3_000 }],
  ["POST /api/money/reopen-goal", { input: () => seen(first), rows: 3_000 }],
  [
    "POST /api/money/correct-goals",
    { input: () => ({ goals: [{ id: newId(), goalId: goal, was: 0, now: 500_00 }] }), rows: 3_000 },
  ],
  ["POST /api/money/remove-category", { input: () => seen(food), rows: 3_000 }],
  ["POST /api/money/show-category", { input: () => seen(food), rows: 3_000 }],
  ["POST /api/money/save-account", { input: () => ownAccount, rows: 3_000 }],
  [
    "POST /api/money/reorder",
    { input: () => ({ list: "accounts", ids: [account, card, bank] }), rows: 3_000 },
  ],
  // Something in and out again, as an account that was never used is not closed but deleted.
  [
    "POST /api/money/save-entry",
    { input: () => entry("move", { toAccountId: account, categoryId: null }), rows: 6_000 },
  ],
  [
    "POST /api/money/save-entry",
    {
      input: () => entry("move", { accountId: account, toAccountId: bank, categoryId: null }),
      rows: 6_000,
    },
  ],
  [
    "POST /api/money/close-account",
    { input: async () => ({ ...(await seen(account)), insteadId: null }), rows: 3_000 },
  ],
  ["POST /api/money/reopen-account", { input: () => seen(account), rows: 3_000 }],
  ["POST /api/timeline/save-item", { input: () => ownItem, rows: 6_000 }],
  [
    "POST /api/timeline/log-use",
    { input: () => ({ itemId: item, weekOf: "2026-12-21", count: 1, version: 0 }), rows: 3_000 },
  ],
  [
    "POST /api/timeline/settle",
    { input: () => ({ itemId: item, date: today, result: "paid" }), rows: 6_000 },
  ],
  ["POST /api/timeline/end-item", { input: () => ({ id: item, version: 1 }), rows: 6_000 }],
  [
    "POST /api/decisions/put-off",
    {
      input: () => ({
        cards: [{ key: `card-bill:${card}:2026-12-20`, until: "2026-12-26", amount: 1_00 }],
      }),
    },
  ],
  [
    "POST /api/money/confirm-statement",
    {
      input: () => ({
        accountId: card,
        statementDate: bill.statementDate,
        amount: 900_00,
        nextBill,
      }),
      rows: 6_000,
    },
  ],
  ["POST /api/money/reopen-bill", { input: () => bill, rows: 6_000 }],
  [
    "POST /api/money/pay-bill",
    {
      input: async () => {
        const { body } = await phone.send(timelineContracts.moneySnapshot, {})
        const [facts] = body.cards
        const own =
          facts && cardBills(facts, today).find((one) => one.statementDate === bill.statementDate)
        const amount = (own?.taken ?? 0) + (own?.left ?? 0)
        return { ...bill, entry: entry("move", { toAccountId: card, categoryId: null, amount }) }
      },
      rows: 6_000,
    },
  ],
  [
    "POST /api/money/check-balance",
    {
      input: async () => {
        const { body } = await phone.send(timelineContracts.moneySnapshot, {})
        const answers = Object.fromEntries(body.items.map(({ item: { name } }) => [name, true]))
        return checkFor(body, { accountId: bank, amount: 0 }, { answers })
      },
      rows: 6_000,
    },
  ],

  ["POST /api/settings/start-export", { input: () => ({}) }],
  ...ownTables.map((table): [string, Try] => [
    "GET /api/settings/export-page",
    { input: () => ({ table }), rows: 1_300 },
  ]),
]
/** What these read does not grow with the years. */
const isElsewhere = (path: string) => path.startsWith("/api/access/") || path === "/api/health"

beforeAll(async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
  await openTenYears()
  phone = await Phone.new()
  await phone.setUp()
  const stores = makeStores({ DB })
  phone.change = () => ({ ...makeContainer(env, stores), clock: { now: () => phone.now } })
})

it("has a request for every route", () => {
  const all = routes
    .filter(({ path }) => !isElsewhere(path))
    .map((one) => `${one.method} ${one.path}`)
  expect([...new Set(tries.map(([name]) => name))].sort()).toEqual(all.sort())
})

it.each(tries)("%s stays within the limits", async (name, { input, rows = 200 }) => {
  const route = routes.find((one) => `${one.method} ${one.path}` === name)
  if (route === undefined) throw new Error(`no route ${name}`)
  if (name.endsWith("start-export")) await phone.confirm()
  const asked = await input()
  sent.length = 0
  const { status, body } = await phone.send(route as unknown as AnyContract, asked)
  expect({ status, body }).toMatchObject({ status: 200 })
  if (typeof body === "object" && "changeId" in body) changeId = String(body.changeId)

  expect(sent.length, "statements").toBeLessThanOrEqual(ceiling)
  // What was written is not written again to count what was read.
  const reads = sent.filter(({ sql }) => /^\s*(select|with)/i.test(sql))
  sent.splice(0, sent.length, ...reads)
  expect(await rowsRead(), "rows").toBeLessThanOrEqual(rows)
  if (!name.endsWith("export-page")) {
    expect(JSON.stringify(body).length / 1000, "KB").toBeLessThan(answerSize)
  }
})
