import { env } from "cloudflare:workers"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { cardBills } from "../../src/modules/money/domain"
import { makeMoneyReader } from "../../src/modules/money/infrastructure"
import { makeGetHome } from "../../src/modules/timeline/application"
import { mostAdded, safeToSpend } from "../../src/modules/timeline/domain"
import { startOf } from "../../src/shared/date"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  personRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import { contextOf } from "../helpers/context"
import { homeSets } from "./home-sets"
import { moneyWorlds } from "./money-worlds"
import { openTenYears, tenYears } from "./ten-years"
import { watchD1 } from "./watch-d1"

const morning = startOf("2026-12-25", "Asia/Kolkata")

// Another one in every run. A failure names it, so that it can be put here to look for the cause.
const seed = Math.floor(Math.random() * 2 ** 31)

describe.each(moneyWorlds)("Home in %s", (_, open) => {
  const own = {
    accountTypes: startTypes,
    accounts: [
      accountRow("Main bank"),
      cardRow("Everyday card", { position: 1 }),
      personRow("Ravi"),
    ],
    balanceChecks: [
      checkRow("Main bank", 25_000_00),
      checkRow("Everyday card", 0),
      checkRow("Ravi", 0),
    ],
    categories: startCategories,
  }

  it("lists what was typed today, whatever day it is about, the latest first", async () => {
    const food = categoryOf("Food").id
    const app = await open({
      ...own,
      items: [itemRow("Rent")],
      transactions: [
        entryRow("last thing of yesterday", { date: "2026-12-25", enteredAt: morning - 1 }),
        entryRow("lunch", { note: "Lunch", categoryId: food, enteredAt: morning, amount: 240_00 }),
        entryRow("old", { categoryId: food, date: "2026-08-01", enteredAt: morning + 1 }),
        entryRow("lent", {
          ...{ kind: "move", toAccountId: idOf("Ravi"), enteredAt: morning + 2 },
          date: "2026-12-25",
        }),
        entryRow("pay", {
          ...{ kind: "in", categoryId: categoryOf("Salary").id, enteredAt: morning + 3 },
        }),
        entryRow("taken", { assumed: true, itemId: idOf("Rent"), enteredAt: morning + 4 }),
      ],
    })
    const { addedToday } = await app.home()
    expect(addedToday.map(({ title, tone, amount }) => [title, tone, amount])).toEqual([
      ["Salary", "in", 200_00],
      ["Lent to Ravi", "moved", 200_00],
      ["Food", "out", 200_00],
      ["Lunch", "out", 240_00],
    ])
    expect(new Set(addedToday.map(({ area }) => area))).toEqual(new Set(["money"]))
  })

  it("brings no more than a person types in a day", async () => {
    const app = await open({
      ...own,
      transactions: Array.from({ length: mostAdded + 5 }, (_, index) =>
        entryRow(`row ${String(index)}`, { note: String(index), enteredAt: morning + index }),
      ),
    })
    const { addedToday } = await app.home()
    expect(addedToday).toHaveLength(mostAdded)
    expect(addedToday[0]?.title).toBe(String(mostAdded + 4))
  })

  it("adds up a week of everyday spending, without bills, less what came back", async () => {
    const app = await open({
      ...own,
      items: [itemRow("Rent")],
      transactions: [
        entryRow("too old", { date: "2026-12-18" }),
        entryRow("first", { date: "2026-12-19", amount: 100_00 }),
        entryRow("a", { date: "2026-12-25", amount: 570_00 }),
        entryRow("b", { date: "2026-12-25", amount: 30_00, accountId: idOf("Everyday card") }),
        entryRow("refund", { date: "2026-12-25", amount: 50_00, kind: "back" }),
        entryRow("rent", { date: "2026-12-25", itemId: idOf("Rent") }),
        entryRow("tomorrow", { date: "2026-12-26" }),
        entryRow("pay", { date: "2026-12-24", kind: "in" }),
        entryRow("lent", { date: "2026-12-24", kind: "move", toAccountId: idOf("Ravi") }),
      ],
    })
    expect((await app.home()).glance.money.days).toEqual([100_00, 0, 0, 0, 0, 0, 550_00])
  })

  it("three hundred random households are as safe as their whole history says", async () => {
    const wrong = []
    let short = 0
    for (const { start, expected } of await homeSets(300, seed)) {
      const { snapshot } = await (await open(start)).home()
      const [found, right] = [safeToSpend(snapshot), safeToSpend(expected)]
      if (right.raw < 0) short++
      const billsOf = ({ cards, today }: typeof snapshot) =>
        cards.map((facts) => cardBills(facts, today))
      if (
        JSON.stringify(found) !== JSON.stringify(right) ||
        JSON.stringify(billsOf(snapshot)) !== JSON.stringify(billsOf(expected))
      )
        wrong.push({ found, right, start })
    }
    expect(wrong.slice(0, 1), `seed ${String(seed)}`).toEqual([])
    expect(short).toBeGreaterThan(20)
    expect(short).toBeLessThan(280)
  }, 120_000)
})

describe("Home after ten years of entries", () => {
  const { watched, sent, rowsRead } = watchD1()
  beforeAll(async () => {
    await openTenYears()
  })

  it("comes in one batch, by an index, and reads at most 3,000 rows", async () => {
    expect(tenYears).toBeGreaterThan(30_000)
    const batch = vi.spyOn(env.DB, "batch")
    const home = await makeGetHome({ money: makeMoneyReader(watched) })(
      {},
      contextOf({ today: "2026-12-25" }),
    )
    // The access check is the other one.
    expect(batch).toHaveBeenCalledTimes(1)
    batch.mockRestore()
    expect(home.snapshot.items).toHaveLength(20)
    expect(home.glance.money.days.every((spent) => spent > 0)).toBe(true)
    expect(sent.length).toBeLessThanOrEqual(12)
    expect(await rowsRead()).toBeLessThanOrEqual(3_000)

    for (const { sql, values } of sent.slice(-3)) {
      const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .bind(...values)
        .all<{ detail: string }>()
      expect(results[0]?.detail).toMatch(
        /^SEARCH (transactions|decisions) USING INDEX (transactions|decisions)_/,
      )
    }
  })
})
