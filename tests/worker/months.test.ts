import { env } from "cloudflare:workers"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { makeGetHistory, makeGetMonth } from "../../src/modules/money/application"
import type { MonthTotals } from "../../src/modules/money/domain"
import { makeMoneyReader } from "../../src/modules/money/infrastructure"
import {
  accountRow,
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
import { settingsRow } from "../fixtures/settings"
import { contextOf } from "../helpers/context"
import type { Start } from "../memory/world"
import { monthSets } from "../months/month-sets"
import { plainHistory, plainMonth } from "../months/plain-months"
import { homeSets } from "./home-sets"
import { moneyWorlds } from "./money-worlds"
import { openTenYears, tenYears } from "./ten-years"
import { watchD1 } from "./watch-d1"

const today = "2026-12-25"
const context = contextOf({ today })

// Another one in every run. A failure names it, so that it can be put here to look for the cause.
const seed = Math.floor(Math.random() * 2 ** 31)

const byId = <T extends { id: string | null }>(all: readonly T[]): T[] =>
  all.toSorted((a, b) => ((a.id ?? "") < (b.id ?? "") ? -1 : 1))
/** The same amounts, whatever comes first of those that are as large. */
const inAnyOrder = ({ byCategory, byAccount, ...rest }: MonthTotals) => ({
  ...rest,
  byCategory: byId(byCategory).map((one) => ({ ...one, parts: byId(one.parts) })),
  byAccount: byId(byAccount),
})

describe.each(moneyWorlds)("the months in %s", (_, open) => {
  const own: Start = {
    settings: [settingsRow({ trackingSince: "2026-08-01" })],
    accountTypes: startTypes,
    accounts: [
      accountRow("Main bank"),
      cardRow("Everyday card", { position: 1 }),
      personRow("Ravi"),
    ],
    balanceChecks: [
      checkRow("Main bank", 25_000_00, { date: "2026-08-01" }),
      checkRow("Everyday card", 0, { date: "2026-08-01" }),
      checkRow("Ravi", 0, { date: "2026-08-01" }),
    ],
    categories: startCategories,
  }

  it("add up to what every entry says, one after the other", async () => {
    const wrong = []
    let refunded = 0
    let empty = 0
    for (const { home, monthStart, lookAt } of await monthSets(120, seed)) {
      const { money } = await open(home.rows)
      const ports = { money, monthStart }
      for (const start of [undefined, lookAt]) {
        const { month, before, after, totals, usualDay, lastMonth } = await makeGetMonth(ports)(
          { start },
          context,
        )
        const found = {
          month: { start: month.start, end: month.end },
          ...{ hasBefore: before !== null, hasAfter: after !== null, usualDay },
          totals: inAnyOrder(totals),
          lastMonth: lastMonth && {
            ...lastMonth,
            byCategory: inAnyOrder({ ...totals, ...lastMonth }).byCategory,
          },
        }
        const right = plainMonth(home, start ?? today)
        if (right.totals.spending < 0) refunded++
        const differ = differences(found, right)
        if (differ.length > 0) wrong.push({ differ, start, home })
      }

      const history = await makeGetHistory(ports)({ months: 6 }, context)
      const found = {
        months: history.months.map(({ start, end, flows }) => ({ start, end, flows })),
        balances: history.balances,
      }
      const right = plainHistory(home, 6)
      if (right.balances.some(({ ends }) => ends[0] === null && ends[4] !== null)) empty++
      const differ = differences(found, right)
      if (differ.length > 0) wrong.push({ differ, home })
    }
    expect(wrong.slice(0, 1), `seed ${String(seed)}`).toEqual([])
    expect(refunded).toBeGreaterThan(10)
    expect(empty).toBeGreaterThan(10)
  }, 240_000)

  it("have a history that ends with what the accounts hold, with every bill taken as paid", async () => {
    let assumed = 0
    for (const { start } of await homeSets(100, seed)) {
      // Without rent and salary, as a date of theirs is open until it is stored as paid.
      const transactions = start.transactions?.filter(({ itemId }) => itemId === null) ?? []
      const app = await open({
        ...{ ...start, transactions, items: [], settlements: [] },
        settings: [settingsRow({ trackingSince: "2026-01-01" })],
      })
      const [lists, history] = [await app.lists(), await app.history({ months: 6 })]
      const now = new Map(lists.accounts.map(({ id, balance }) => [id, balance]))
      const last = new Map(history.balances.map(({ accountId, ends }) => [accountId, ends.at(-1)]))
      expect(last, `seed ${String(seed)}`).toEqual(now)
      const stored = new Set((await app.rows("transactions")).map(({ id }) => id))
      await app.assumeBills()
      const after = await app.rows("transactions")
      if (after.some(({ id }) => !stored.has(id))) assumed++
      // Stored or not, it was there before.
      expect(await app.history({ months: 6 }), `seed ${String(seed)}`).toEqual(history)
    }
    expect(assumed).toBeGreaterThan(5)
  }, 240_000)

  it("a month brings its largest expenses, of the days up to today", async () => {
    const app = await open({
      ...own,
      transactions: [
        entryRow("small", { date: "2026-11-02", amount: 10_00 }),
        entryRow("large", { date: "2026-11-30", amount: 900_00 }),
        entryRow("third", { date: "2026-11-05", amount: 200_00 }),
        entryRow("second", { date: "2026-11-01", amount: 300_00 }),
        entryRow("refund", { date: "2026-11-05", amount: 5_000_00, kind: "back" }),
        entryRow("lent", {
          ...{ date: "2026-11-05", amount: 5_000_00, kind: "move", toAccountId: idOf("Ravi") },
        }),
        entryRow("later", { date: "2026-12-01", amount: 5_000_00 }),
      ],
    })
    const month = await app.month({ start: "2026-11-10" })
    expect(month.month.name).toBe("2026-11")
    expect(month.biggest.map(({ id }) => id)).toEqual(["large", "second", "third"].map(idOf))
    // A day of the month beside it leads there.
    expect((await app.month({ start: month.after ?? undefined })).month.name).toBe("2026-12")
    expect((await app.month({ start: month.before ?? undefined })).month.name).toBe("2026-10")
  })

  it("a day to come is one of this month, which nothing follows", async () => {
    const app = await open(own)
    const month = await app.month({ start: "2031-01-01" })
    expect(month).toMatchObject({ after: null, month: { name: "2026-12" } })
    expect(month.totals).toMatchObject({ spending: 0, byDay: [] })
  })

  it("a salary that came before its month began counts in that month", async () => {
    const app = await open({
      ...own,
      items: [
        itemRow("Salary", {
          ...{ entryKind: "in", label: "income", isMainIncome: true, startsOn: "2026-08-28" },
          rule: { repeats: "month", every: 1, day: 28 },
        }),
      ],
      settlements: [settlementRow("Salary", "2026-11-28")],
      transactions: [
        entryRow("Salary paid 2026-11-28", {
          ...{ kind: "in", amount: 80_000_00, date: "2026-11-26", itemId: idOf("Salary") },
          categoryId: categoryOf("Salary").id,
        }),
      ],
    })
    const { month, totals } = await app.month({})
    expect(month).toEqual({ name: "2026-12", start: "2026-11-28", end: "2026-12-27" })
    expect(totals.income).toBe(80_000_00)
    const { months, balances } = await app.history({ months: 6 })
    // Nothing is known of the first one, which ended before August.
    expect(months.map(({ flows }) => flows?.income)).toEqual([undefined, 0, 0, 0, 0, 80_000_00])
    // The account has it from the day it came.
    const bank = balances.find(({ accountId }) => accountId === idOf("Main bank"))
    expect(bank?.ends).toEqual([
      null,
      null,
      ...[25_000_00, 25_000_00],
      25_000_00,
      105_000_00,
      105_000_00,
    ])
  })

  it("shows the checked figure in the month of a check, and nothing before the first", async () => {
    const app = await open({
      ...own,
      balanceChecks: [
        ...(own.balanceChecks ?? []).filter(({ accountId }) => accountId !== idOf("Main bank")),
        checkRow("Main bank", 9_000_00, { date: "2026-10-31" }),
        checkRow("Main bank", 5_555_00, { date: "2026-11-30" }),
      ],
      transactions: [entryRow("spent", { date: "2026-12-02", amount: 55_00 })],
    })
    const bank = (await app.history({ months: 6 })).balances.find(
      ({ accountId }) => accountId === idOf("Main bank"),
    )
    expect(bank?.ends).toEqual([null, null, null, null, 9_000_00, 5_555_00, 5_500_00])
  })

  it("the start of the month moves no balance of today", async () => {
    const [first] = await monthSets(1, seed)
    if (first === undefined) throw new Error("one was asked for")
    const { money } = await open(first.home.rows)
    const now = async (monthStart: number | "payday") => {
      const { balances } = await makeGetHistory({ money, monthStart })({ months: 6 }, context)
      return balances.map(({ ends }) => ends.at(-1))
    }
    const each = await Promise.all(["payday" as const, 1, 10, 25, 26, 28].map(now))
    expect(new Set(each.map((one) => JSON.stringify(one))).size).toBe(1)
  })

  it("the entries of one day come alone, whatever kind they are", async () => {
    const app = await open({
      ...own,
      transactions: [
        entryRow("before", { date: "2026-12-03" }),
        entryRow("bought", { date: "2026-12-04", enteredAt: 1 }),
        entryRow("came", { date: "2026-12-04", enteredAt: 2, kind: "in" }),
        entryRow("after", { date: "2026-12-05" }),
      ],
    })
    const page = await app.entries({ show: "all", search: "", amounts: "shown", on: "2026-12-04" })
    expect(page.entries.map(({ id }) => id)).toEqual([idOf("came"), idOf("bought")])
    expect(page.next).toBeNull()
  })

  it("an account that was closed keeps its past", async () => {
    const app = await open({
      ...own,
      accounts: [
        ...(own.accounts ?? []),
        accountRow("Old wallet", { typeId: typeOf("Wallet").id, closedAt: 1 }),
      ],
      balanceChecks: [
        ...(own.balanceChecks ?? []),
        checkRow("Old wallet", 700_00, { date: "2026-08-01" }),
      ],
      transactions: [
        entryRow("last", { accountId: idOf("Old wallet"), date: "2026-11-05", amount: 700_00 }),
      ],
    })
    const wallet = (await app.history({ months: 6 })).balances.find(
      ({ accountId }) => accountId === idOf("Old wallet"),
    )
    expect(wallet?.ends).toEqual([null, null, 700_00, 700_00, 700_00, 0, 0].slice(0, 7))
  })
})

/** Where two answers differ, by the path to each figure. */
function differences(found: unknown, right: unknown, path = ""): string[] {
  const isTree = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null
  if (!isTree(found) || !isTree(right))
    return found === right ? [] : [`${path}: ${String(found)}, not ${String(right)}`]
  const keys = new Set([...Object.keys(found), ...Object.keys(right)])
  return [...keys].flatMap((key) => differences(found[key], right[key], `${path}/${key}`))
}

describe("months after ten years of entries", () => {
  const { watched, sent, rowsRead } = watchD1()
  const money = makeMoneyReader(watched)
  beforeAll(async () => {
    await openTenYears()
  })

  it.each([
    ["a month", () => makeGetMonth({ money })({}, context), 3],
    ["six months", () => makeGetHistory({ money })({ months: 6 }, context), 16],
  ])("%s takes few statements and rows, by an index", async (_, read, most) => {
    expect(tenYears).toBeGreaterThan(30_000)
    sent.length = 0
    const batch = vi.spyOn(env.DB, "batch")
    await read()
    // The start of the month has to be known first.
    expect(batch).toHaveBeenCalledTimes(2)
    batch.mockRestore()
    expect(sent.length).toBeLessThanOrEqual(most + 3)
    expect(await rowsRead()).toBeLessThanOrEqual(6_000)
    for (const { sql, values } of sent.filter((one) => one.sql.includes('"transactions"'))) {
      const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .bind(...values)
        .all<{ detail: string }>()
      const scans = results
        .map(({ detail }) => detail)
        .filter((one) => /^SCAN.*transactions/.test(one))
      expect(scans).toEqual([])
    }
  })
})
