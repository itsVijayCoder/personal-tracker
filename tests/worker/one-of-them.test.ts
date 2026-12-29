import { env } from "cloudflare:workers"
import { beforeAll, describe, expect, it } from "vitest"
import {
  makeGetAccount,
  makeGetCategory,
  makeGetEntries,
  makeGetHistory,
  makeGetLists,
  makeGetMonth,
} from "../../src/modules/money/application"
import { type AccountView, manyEntries, whereItGoes } from "../../src/modules/money/domain"
import { makeMoneyReader } from "../../src/modules/money/infrastructure"
import { makeGetHome } from "../../src/modules/timeline/application"
import { ahead, planBar } from "../../src/modules/timeline/domain"
import { addDays, type DateKey, daysBetween } from "../../src/shared/date"
import {
  accountRow,
  categoryOf,
  categoryRow,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  personRow,
  settlementRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import { settingsRow } from "../fixtures/settings"
import { contextOf } from "../helpers/context"
import type { Start } from "../memory/world"
import { monthSets } from "../months/month-sets"
import { plainCategory, plainDays } from "../months/plain-months"
import { moneyWorlds, refusal } from "./money-worlds"
import { openTenYears } from "./ten-years"
import { watchD1 } from "./watch-d1"

const today = "2026-12-25"
const context = contextOf({ today })

// Another one in every run. A failure names it, so that it can be put here to look for the cause.
const seed = Math.floor(Math.random() * 2 ** 31)

/** What the line of an account shows on a day: a step stays until the next one. */
const shownOn = ({ balances }: AccountView, day: DateKey) =>
  balances.findLast(({ date }) => date <= day)?.amount

describe.each(moneyWorlds)("one account and one category in %s", (_, open) => {
  const lunch = categoryRow("Lunch", { parentId: categoryOf("Food").id })
  const own: Start = {
    settings: [settingsRow({ trackingSince: "2026-08-01" })],
    accountTypes: startTypes,
    accounts: [accountRow("Main bank"), personRow("Ravi")],
    balanceChecks: [
      checkRow("Main bank", 25_000_00, { date: "2026-08-01" }),
      checkRow("Ravi", 0, { date: "2026-08-01" }),
    ],
    categories: [...startCategories, lunch],
  }

  it("the account has on every day what every entry says", async () => {
    const wrong: unknown[] = []
    let [unknown, moved] = [0, 0]
    for (const { home, monthStart } of await monthSets(60, seed)) {
      const { money } = await open(home.rows)
      for (const { id, behaviour, holder } of home.rows.accounts ?? []) {
        if (holder === "person") continue
        const view = await makeGetAccount({ money, monthStart })({ id }, context)
        const [first] = view.balances
        if (first === undefined) throw new Error("a line without a start")
        const steps = view.balances.map(({ date }) => date)
        // Between its steps the interest of a loan is not drawn.
        const between =
          behaviour === "loan"
            ? []
            : steps.map((date) => addDays(date, -1)).filter((date) => date >= first.date)
        const days = [...new Set([...steps, ...between, ...view.months.map(({ end }) => end)])]
          .filter((date) => date <= today)
          .sort()
        const right = plainDays(home, id, days)
        const found = days.map((day) => shownOn(view, day))
        if (right.includes(null)) unknown++
        if (steps.length > 5) moved++
        const at = right.findIndex((amount, place) => amount !== found[place])
        if (at >= 0) wrong.push({ day: days[at], right: right[at], found: found[at], id, home })
      }
    }
    expect(wrong.slice(0, 1), `seed ${String(seed)}`).toEqual([])
    expect(unknown).toBeGreaterThan(10)
    expect(moved).toBeGreaterThan(20)
  }, 240_000)

  it("the category has in every month what every entry says, and lists just those", async () => {
    const wrong: unknown[] = []
    let split = 0
    for (const { home, monthStart } of await monthSets(60, seed)) {
      const { money } = await open(home.rows)
      for (const id of [categoryOf("Food").id, categoryOf("Travel").id]) {
        const { months } = await makeGetCategory({ money, monthStart })({ id }, context)
        const found = months.map(({ start, end, entries, amount, parts, largestBill }) => ({
          ...{ start, end, entries, amount },
          parts: parts.toSorted((a, b) => ((a.id ?? "") < (b.id ?? "") ? -1 : 1)),
          largestBill,
        }))
        const right = plainCategory(home, id, 6)
        if (right.some(({ parts }) => parts.length > 1)) split++
        if (JSON.stringify(found) !== JSON.stringify(right)) wrong.push({ found, right, home })
        for (const { start, end, entries } of months.slice(-2)) {
          const asked = { show: "all", search: "", amounts: "shown" } as const
          const list = await makeGetEntries({ money })(
            { ...asked, category: id, from: start, to: end },
            context,
          )
          if (list.entries.length !== entries) wrong.push({ start, entries, list, home })
        }
      }
    }
    expect(wrong.slice(0, 1), `seed ${String(seed)}`).toEqual([])
    expect(split).toBeGreaterThan(10)
  }, 240_000)

  it("agree with Home, Spending, Income, Plan and Accounts to the paisa", async () => {
    let [balances, spent, came, back] = [0, 0, 0, 0]
    for (const { home, monthStart } of await monthSets(200, seed + 1)) {
      const { money } = await open(home.rows)
      const ports = { money, monthStart }
      const lists = await makeGetLists({ money })({}, context)
      const { snapshot, glance } = await makeGetHome({ money })({}, context)
      const { lines } = ahead(snapshot).safe
      const history = await makeGetHistory(ports)({ months: 6 }, context)
      const month = await makeGetMonth(ports)({}, context)
      for (const { accountId, ends } of history.balances) {
        if (home.rows.accounts?.find(({ id }) => id === accountId)?.holder === "person") continue
        const view = await makeGetAccount(ports)({ id: accountId }, context)
        expect(view.months.map(({ name }) => name)).toEqual(history.months.map(({ name }) => name))
        const atEnds = view.months.map(({ end }) => shownOn(view, end < today ? end : today))
        expect([view.balances[0]?.amount, ...atEnds], `seed ${String(seed)}`).toEqual(ends)
        const listed = lists.accounts.find(({ id }) => id === accountId)
        expect(ends.at(-1), `seed ${String(seed)}`).toBe(listed?.balance)
        const onHome = lines.find((line) => line.of === "account" && line.accountId === accountId)
        if (onHome === undefined) continue
        balances++
        expect(onHome.amount, `seed ${String(seed)}`).toBe(ends.at(-1))
      }
      for (const { date, everyday } of month.totals.byDay) {
        const ago = daysBetween(date, today)
        if (ago < 0 || ago >= glance.money.days.length) continue
        if (everyday !== 0) spent++
        expect(glance.money.days.at(-1 - ago), `seed ${String(seed)}`).toBe(everyday)
      }

      // Income: its figure, its bars, the list below them and where it went.
      const { totals } = month
      const { income, spending, toLoans, refunds } = totals
      // The bars say that nothing is known only where nobody has entered anything at all.
      const isUntouched = month.trackingSince === null && home.rows.transactions?.length === 0
      expect(history.months.at(-1)?.flows, `seed ${String(seed)}`).toEqual(
        isUntouched ? null : { income, spending, toLoans },
      )
      const parts = whereItGoes(totals).reduce((sum, { amount }) => sum + amount, 0)
      expect(parts, `seed ${String(seed)}`).toBe(income)
      const { start: from, end: to } = month.month
      const asked = { show: "in", search: "", amounts: "shown", from, to } as const
      const list = await makeGetEntries({ money })(asked, context)
      const sumOf = (kind: "in" | "back") =>
        list.entries.reduce((sum, one) => sum + (one.kind === kind ? one.amount : 0), 0)
      expect(list.next).toBeNull()
      expect([sumOf("in"), sumOf("back")], `seed ${String(seed)}`).toEqual([income, refunds])
      if (income > 0) came++
      if (refunds > 0) back++

      // Plan: the bar is the figure of Home, and all of the money that Home counts.
      const { safe } = ahead(snapshot)
      const bar = planBar(safe)
      const inBar = Object.fromEntries(bar.parts.map(({ of, amount }) => [of, amount]))
      expect(inBar.safe, `seed ${String(seed)}`).toBe(safe.amount)
      expect(
        bar.parts.reduce((sum, { amount }) => sum + amount, 0),
        `seed ${String(seed)}`,
      ).toBe(bar.held + bar.over)
      for (const { id, amount } of month.totals.byCategory) {
        if (id === null) continue
        const view = await makeGetCategory(ports)({ id }, context)
        expect(view.months.at(-1)?.amount, `seed ${String(seed)}`).toBe(amount)
      }
    }
    expect(balances).toBeGreaterThan(100)
    expect(spent).toBeGreaterThan(100)
    expect(came).toBeGreaterThan(50)
    expect(back).toBeGreaterThan(20)
  }, 240_000)

  it("an income category has what came in, in the month in which it was due", async () => {
    const salary = categoryOf("Salary").id
    const app = await open({
      ...own,
      items: [
        itemRow("Salary", {
          ...{ entryKind: "in", label: "income", isMainIncome: true, startsOn: "2026-08-28" },
          rule: { repeats: "month", every: 1, day: 28 },
        }),
      ],
      settlements: [settlementRow("Salary", "2026-11-28"), settlementRow("Salary", "2026-10-28")],
      transactions: [
        entryRow("Salary paid 2026-11-28", {
          ...{ kind: "in", amount: 80_000_00, date: "2026-11-26", itemId: idOf("Salary") },
          categoryId: salary,
        }),
        entryRow("Salary paid 2026-10-28", {
          ...{ kind: "in", amount: 79_000_00, date: "2026-10-28", itemId: idOf("Salary") },
          categoryId: salary,
        }),
      ],
    })
    const { months } = await app.oneCategory({ id: salary })
    // Nothing is known of the first one, which ended before August.
    expect(months.map(({ amount }) => amount)).toEqual([
      ...[null, 0, 0, 0],
      ...[79_000_00, 80_000_00],
    ])
    const list = async (from: DateKey, to: DateKey) => {
      const asked = { show: "all", search: "", amounts: "shown", category: salary } as const
      return (await app.entries({ ...asked, from, to })).entries.map(({ date }) => date)
    }
    expect(await list("2026-11-28", "2026-12-25")).toEqual(["2026-11-26"])
    expect(await list("2026-10-28", "2026-11-27")).toEqual(["2026-10-28"])
  })

  it("a salary that came early is in the list of the month in which it is due", async () => {
    const { id: category } = categoryOf("Salary")
    const { money } = await open({
      ...own,
      items: [
        itemRow("Salary", {
          ...{ entryKind: "in", label: "income", isMainIncome: true, startsOn: "2026-12-28" },
          rule: { repeats: "week", every: 2 },
        }),
      ],
      settlements: [settlementRow("Salary", "2026-12-28")],
      transactions: [
        entryRow("Salary paid 2026-12-28", {
          ...{ kind: "in", amount: 40_000_00, date: "2026-12-24", itemId: idOf("Salary") },
          categoryId: category,
        }),
      ],
    })
    const month = (await makeGetCategory({ money })({ id: category }, context)).months.at(-1)
    expect(month).toMatchObject({ end: "2026-12-31", amount: 40_000_00, entries: 1 })
    const asked = { show: "all", search: "", amounts: "shown", category } as const
    const days = { from: "2026-12-01", to: "2026-12-31" } as const
    const { entries } = await makeGetEntries({ money })({ ...asked, ...days }, context)
    expect(entries.map(({ date }) => date)).toEqual(["2026-12-24"])
  })

  it("the account knows how many entries it has, and brings a closed one too", async () => {
    const app = await open({
      ...own,
      accounts: [...(own.accounts ?? []), accountRow("Old wallet", { closedAt: 1 })],
      balanceChecks: [
        ...(own.balanceChecks ?? []),
        checkRow("Old wallet", 700_00, { date: "2026-08-01" }),
      ],
      transactions: [
        entryRow("long ago", { date: "2025-01-05" }),
        entryRow("to Ravi", { kind: "move", toAccountId: idOf("Ravi") }),
        entryRow("back", {
          ...{ kind: "move", accountId: idOf("Ravi") },
          toAccountId: idOf("Main bank"),
        }),
        entryRow("last", { accountId: idOf("Old wallet"), date: "2026-11-05", amount: 700_00 }),
      ],
    })
    expect((await app.oneAccount({ id: idOf("Main bank") })).entries).toBe(3)
    const wallet = await app.oneAccount({ id: idOf("Old wallet") })
    expect(wallet).toMatchObject({
      entries: 1,
      balances: [{ amount: null }, {}, { amount: 0 }, {}],
    })
  })

  it("refuse what is not there, and somebody else's account", async () => {
    const app = await open(own)
    expect(await refusal(app.oneAccount({ id: idOf("nobody") }))).toMatch(/not there/)
    expect(await refusal(app.oneAccount({ id: idOf("Ravi") }))).toMatch(/not there/)
    expect(await refusal(app.oneCategory({ id: idOf("nothing") }))).toMatch(/not there/)
  })

  it("a month from longer ago brings the six that end with it", async () => {
    const app = await open({
      ...own,
      transactions: [
        entryRow("old", { categoryId: lunch.id, amount: 90_00, date: "2026-02-10" }),
        entryRow("new", { categoryId: lunch.id, amount: 70_00, date: "2026-10-10" }),
      ],
    })
    const food = categoryOf("Food").id
    const of = async (month?: DateKey) => (await app.oneCategory({ id: food, month })).months
    const old = await of("2026-02-01")
    expect(old.map(({ name }) => name)).toEqual([
      ...["2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02"],
    ])
    expect(old.at(-1)).toMatchObject({ amount: 90_00, entries: 1 })
    // One of the last six leaves them as they are, so that they stand still while one is chosen.
    expect(await of("2026-10-01")).toEqual(await of())
    expect((await of()).at(-3)).toMatchObject({ amount: 70_00 })
  })

  it("a smaller category leads to the one it is in", async () => {
    const app = await open({
      ...own,
      transactions: [
        entryRow("lunch", { categoryId: lunch.id, amount: 240_00 }),
        entryRow("food", { categoryId: categoryOf("Food").id, amount: 60_00 }),
      ],
    })
    const { months } = await app.oneCategory({ id: lunch.id })
    expect(months.at(-1)).toMatchObject({ amount: 300_00, entries: 2 })
  })
})

describe("one of them after ten years of entries", () => {
  const { watched, sent, rowsRead } = watchD1()
  const money = makeMoneyReader(watched)
  const list = { show: "all", search: "", amounts: "shown" } as const
  beforeAll(async () => {
    await openTenYears()
  })

  it.each([
    ["an account", () => makeGetAccount({ money })({ id: idOf("Main bank") }, context), 16],
    ["a category", () => makeGetCategory({ money })({ id: categoryOf("Food").id }, context), 5],
    [
      "the entries of a category",
      () =>
        makeGetEntries({ money })(
          { ...list, category: categoryOf("Food").id, from: "2026-12-01", to: "2026-12-25" },
          context,
        ),
      1,
    ],
  ] as const)("%s takes few statements and rows, by an index", async (_, read, most) => {
    sent.length = 0
    await read()
    expect(sent.length).toBeLessThanOrEqual(most + 3)
    expect(await rowsRead()).toBeLessThanOrEqual(8_000)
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

  it("does not count further than anybody reads", async () => {
    const { entries } = await makeGetAccount({ money })({ id: idOf("Main bank") }, context)
    expect(entries).toBe(manyEntries)
  })
})
