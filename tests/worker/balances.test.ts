import { env } from "cloudflare:workers"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { makeGetLists } from "../../src/modules/money/application"
import { makeMoneyReader } from "../../src/modules/money/infrastructure"
import { makeGetMoneySnapshot } from "../../src/modules/timeline/application"
import { project } from "../../src/modules/timeline/domain"
import { openDatabase } from "../../src/platform/database/open"
import { categoryOf, idOf, startTypes } from "../fixtures/lists"
import { contextOf } from "../helpers/context"
import { memoryMoneyReader } from "../memory/money"
import type { MoneyApp } from "../memory/money-app"
import { openMemory, type Start } from "../memory/world"
import { balanceSets, today } from "./balance-sets"
import { entryBack, openTenYears, tenYears } from "./ten-years"
import { watchD1 } from "./watch-d1"
import { openD1 } from "./worlds"

const context = contextOf({ today })

// Another one in every run. A failure names it, so that it can be put here to look for the cause.
const seed = Math.floor(Math.random() * 2 ** 31)
const five = await Promise.all([0, 1, 2, 3, 4].map((part) => balanceSets(100, seed + part)))

// In parts, as what is behind the lists of a person is small, and grows with its square here.
describe.each(five.map((sets, part) => ({ sets, part })))(
  "random sets of accounts, checks and entries, part $part of five hundred",
  ({ sets, part }) => {
    const all: Start = {
      accountTypes: startTypes,
      accounts: sets.flatMap(({ accounts }) => accounts),
      balanceChecks: sets.flatMap(({ checks }) => checks),
      cardStatements: sets.flatMap(({ bills }) => bills),
      transactions: sets.flatMap(({ entries }) => entries),
      items: sets.flatMap(({ items }) => items),
    }

    it.each([
      [
        "D1",
        async () => {
          await openD1(all)
          return makeMoneyReader(openDatabase(env))
        },
      ],
      ["memory", () => Promise.resolve(memoryMoneyReader(openMemory(all).memory))],
    ])("have the balances of the rules in %s", async (_, open) => {
      const lists = await makeGetLists({ money: await open() })({}, context)
      const found = new Map(
        [...lists.accounts, ...lists.people].map((one) => [one.id, one.balance]),
      )
      const wrong = sets.flatMap(({ expected, ...given }) =>
        Object.entries(expected)
          .filter(([id, balance]) => found.get(id) !== balance)
          .map(([id, balance]) => ({ id, balance, found: found.get(id), given })),
      )
      expect(found.size).toBe(600)
      // The first one says enough.
      expect(wrong.slice(0, 1), `seed ${String(seed + part)}`).toEqual([])
    })
  },
)

describe("after ten years of entries", () => {
  const { watched, sent, rowsRead } = watchD1()
  const reader = makeMoneyReader(watched)
  const reads = {
    lists: () => reader.lists(today),
    listsAndEntry: () => reader.listsAndEntry(today, entryBack(5), null),
    boughtSince: () => reader.boughtSince("2026-11-30", today),
  }
  /** All of them move, and only when their category goes. */
  const readsAll = { entriesIn: () => reader.entriesIn([idOf("Lunch")]) }

  let app: MoneyApp
  beforeAll(async () => {
    app = await openTenYears()
  })

  it.each(Object.entries({ ...reads, ...readsAll }))(
    "%s looks at entries by an index",
    async (_, read) => {
      sent.length = 0
      await read()
      const onEntries = sent.filter(({ sql }) => sql.includes('"transactions"'))
      expect(onEntries.length).toBeGreaterThan(0)
      for (const { sql, values } of onEntries) {
        const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`)
          .bind(...values)
          .all<{ detail: string }>()
        const scans = results.map(({ detail }) => detail).filter((one) => /^SCAN/.test(one))
        // These are short, whatever their owner does. Everything else is searched.
        const short =
          /^SCAN (accounts|items|settings|categories|\(subquery-\d+\)|CONSTANT ROW|oldest|start|paid$|one$|\w+ USING .*goal(s|_corrections)_)/
        expect(scans.filter((one) => !short.test(one))).toEqual([])
        expect(results.some(({ detail }) => /SEARCH.*transactions_/.test(detail))).toBe(true)
      }
    },
  )

  it.each(Object.entries(reads))("%s reads at most 3,000 rows", async (_, read) => {
    expect(tenYears).toBeGreaterThan(30_000)
    sent.length = 0
    await read()
    const rows = await rowsRead()
    expect(rows).toBeGreaterThan(300)
    expect(rows).toBeLessThanOrEqual(3_000)
  })

  it("the facts of thirty days come in one batch and at most 3,000 rows", async () => {
    sent.length = 0
    const batch = vi.spyOn(env.DB, "batch")
    const snapshot = await makeGetMoneySnapshot({ money: reader })({}, context)
    expect(batch).toHaveBeenCalledTimes(1)
    batch.mockRestore()
    // The access check has read two statements before, in a batch of its own.
    expect(sent.length).toBeLessThanOrEqual(10)
    expect(await rowsRead()).toBeLessThanOrEqual(3_000)

    expect(snapshot.items).toHaveLength(20)
    expect(snapshot.cards.map(({ bills }) => bills.length)).toEqual([2])
    // Ten years of dates, and only those of the last weeks are looked at.
    expect(snapshot.items.flatMap(({ settlements }) => settlements).length).toBeLessThan(80)
    expect(project(snapshot).at(-1)?.movements).toBeDefined()
  })

  it("a smaller category goes in a few statements, and comes back with every entry", async () => {
    const inside = async () => {
      const count = "SELECT count(*) AS entries FROM transactions WHERE category_id = ?"
      return env.DB.prepare(count).bind(idOf("Lunch")).first<number>("entries")
    }
    const before = await inside()
    expect(before).toBeGreaterThan(15_000)

    const batch = vi.spyOn(env.DB, "batch")
    const { id, version, name } = categoryOf("Food")
    const saved = await app.saveCategory({
      id,
      version,
      name,
      kind: "out",
      icon: "food",
      budget: null,
      smaller: [],
    })
    const statements = batch.mock.calls.flatMap(([all]) => all)
    batch.mockRestore()
    // The session and the revision take four more.
    expect(statements.length).toBeLessThanOrEqual(18)
    expect(saved).toMatchObject({ moved: before })
    expect(await inside()).toBe(0)

    await app.undo(saved)
    expect(await inside()).toBe(before)
  })
})
