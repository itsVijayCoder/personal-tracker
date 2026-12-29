import { beforeAll, beforeEach, describe, expect, it } from "vitest"
import type * as z from "zod"
import type { DateKey } from "../../src/shared/date"
import { makeGetEntries } from "../../src/modules/money/application"
import { moneyContracts, type StoredEntry } from "../../src/modules/money/domain"
import { makeMoneyReader } from "../../src/modules/money/infrastructure"
import {
  accountRow,
  cardRow,
  categoryOf,
  categoryRow,
  checkRow,
  entryRow,
  itemRow,
  settlementRow,
  idOf,
  personRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import { contextOf } from "../helpers/context"
import type { MoneyApp } from "../memory/money-app"
import { moneyWorlds } from "./money-worlds"
import { entryBack, openTenYears, tenYears } from "./ten-years"
import { watchD1 } from "./watch-d1"

const asked = moneyContracts.entries.input
type Asked = z.input<typeof asked>

const food = categoryOf("Food").id
const own = {
  accountTypes: startTypes,
  accounts: [accountRow("Main bank"), cardRow("Everyday card", { position: 1 }), personRow("Ravi")],
  balanceChecks: [
    checkRow("Main bank", 5_000_00),
    checkRow("Everyday card", 0),
    checkRow("Ravi", 0),
  ],
  categories: [...startCategories, categoryRow("Lunch", { parentId: food })],
}
const [bank, card, ravi] = ["Main bank", "Everyday card", "Ravi"].map(idOf) as [
  string,
  string,
  string,
]

describe.each(moneyWorlds)("the list of entries in %s", (_, open) => {
  let app: MoneyApp
  /** The names of what comes back, which are in the notes. */
  const names = async (input: Asked = {}) =>
    (await app.entries(asked.parse(input))).entries.map(({ note }) => note)

  const row = (note: string, change: Partial<StoredEntry> = {}) =>
    entryRow(note, { note, ...change })

  it("has those that count in a month: a salary in the one it was due in", async () => {
    const salary = itemRow("Salary", {
      ...{ entryKind: "in", label: "income", isMainIncome: true, startsOn: "2026-10-31" },
      ...{ categoryId: categoryOf("Salary").id, amount: 90_000_00 },
      rule: { repeats: "month", every: 1, day: 31 },
    })
    const came = (due: DateKey, date: DateKey) =>
      row(`Salary paid ${due}`, {
        ...{ kind: "in", date, itemId: salary.id, categoryId: categoryOf("Salary").id },
        amount: 90_000_00,
      })
    const dues = ["2026-10-31", "2026-11-30"] as const
    app = await open({
      ...own,
      items: [salary],
      // The one of October came late, in the month after. The one of November came a day early.
      transactions: [
        came(dues[0], "2026-12-02"),
        came(dues[1], "2026-11-29"),
        row("sold", { kind: "in", date: "2026-11-20" }),
        row("shirt", { kind: "back", date: "2026-12-20" }),
        row("tea", { date: "2026-12-21" }),
      ],
      settlements: dues.map((due) => settlementRow("Salary", due)),
    })
    const december = { show: "in", from: "2026-11-30", to: "2026-12-30" } as const
    expect(await names(december)).toEqual(["shirt", "Salary paid 2026-11-30"])
    expect(await names({ ...december, search: "salary" })).toEqual(["Salary paid 2026-11-30"])
    expect(await names({ show: "in", from: "2026-10-31", to: "2026-11-29" })).toEqual([
      "Salary paid 2026-10-31",
      "sold",
    ])
  })

  describe("with one of each", () => {
    beforeEach(async () => {
      app = await open({
        ...own,
        transactions: [
          row("tea", { date: "2026-12-24", enteredAt: 2, categoryId: food, amount: 30_00 }),
          row("noon", {
            date: "2026-12-24",
            enteredAt: 5,
            categoryId: idOf("Lunch"),
            accountId: card,
            amount: 1_570_00,
          }),
          row("pay", {
            date: "2026-12-25",
            kind: "in",
            categoryId: categoryOf("Salary").id,
            amount: 90_000_00,
          }),
          row("shirt", {
            date: "2026-12-20",
            kind: "back",
            categoryId: categoryOf("Shopping").id,
            accountId: card,
            amount: 400_50,
          }),
          row("lent", { date: "2026-12-19", kind: "move", toAccountId: ravi, amount: 800_00 }),
          row("50%_\\ OFF", { date: "2026-12-18", categoryId: food, accountId: card }),
        ],
      })
    })

    it("is in the order of the days, and of a day what was typed last comes first", async () => {
      const page = await app.entries(asked.parse({}))
      expect(page).toMatchObject({ next: null, found: null })
      expect(await names()).toEqual(["pay", "noon", "tea", "shirt", "lent", "50%_\\ OFF"])
      expect(page.entries[0]).not.toHaveProperty("clientId")
    })

    it.each<[string, Asked, string[]]>([
      ["expenses", { show: "out" }, ["noon", "tea", "50%_\\ OFF"]],
      ["income, with what came back", { show: "in" }, ["pay", "shirt"]],
      ["transfers", { show: "move" }, ["lent"]],
      ["one account", { show: card }, ["noon", "shirt", "50%_\\ OFF"]],
      ["where a transfer goes", { show: ravi }, ["lent"]],
      ["the category above a smaller one", { search: "food" }, ["noon", "tea", "50%_\\ OFF"]],
      ["a person", { search: "RAVI" }, ["lent"]],
      ["the amount", { search: "570" }, ["noon"]],
      ["the amount as it is written", { search: "₹1,570" }, ["noon"]],
      ["paise", { search: "400.5" }, ["shirt"]],
      ["the word for a refund", { search: "refund" }, ["shirt"]],
      ["%", { search: "%" }, ["50%_\\ OFF"]],
      ["_", { search: "_" }, ["50%_\\ OFF"]],
      ["a backslash", { search: "\\" }, ["50%_\\ OFF"]],
      ["a quote", { search: "'" }, []],
      ["two words", { search: "food card" }, ["noon", "50%_\\ OFF"]],
      ["a filter and a word", { show: card, search: "food" }, ["noon", "50%_\\ OFF"]],
      ["a kind and a word", { show: "in", search: "card" }, ["shirt"]],
    ])("finds %s", async (__, input, expected) => {
      expect(await names(input)).toEqual(expected)
    })

    it("does not find an amount while amounts are hidden", async () => {
      expect(await names({ search: "570", amounts: "hidden" })).toEqual([])
      expect(await names({ search: "50", amounts: "hidden" })).toEqual(["50%_\\ OFF"])
    })

    it("adds up what a search finds, less what came back", async () => {
      const found = async (input: Asked) => (await app.entries(asked.parse(input))).found
      expect(await found({ search: "food" })).toEqual({ entries: 3, spent: 1_800_00 })
      expect(await found({ search: "card" })).toEqual({ entries: 3, spent: 1_369_50 })
      expect(await found({ search: "nothing" })).toEqual({ entries: 0, spent: 0 })
      expect(await found({ show: card })).toBeNull()
    })
  })

  it("comes forty at a time, each entry once, also where days and times are the same", async () => {
    const all = Array.from({ length: 95 }, (__, at) =>
      row(`n${String(at)}`, {
        date: at < 50 ? "2026-12-24" : "2026-12-20",
        enteredAt: at % 3,
        categoryId: food,
        ...(at % 2 === 0 && { accountId: card }),
        ...(at % 7 === 0 && { kind: "back" }),
      }),
    )
    app = await open({ ...own, transactions: all })
    for (const [input, count] of [
      [{}, 95],
      [{ search: "food" }, 95],
      [{ show: "in" }, 14],
      [{ show: card }, 48],
      [{ show: bank, search: "n" }, 47],
    ] as const) {
      const seen: string[] = []
      let after: string | undefined
      do {
        const page = await app.entries(asked.parse({ ...input, ...(after && { after }) }))
        expect(page.entries.length).toBeLessThanOrEqual(40)
        // The sum is of everything, and is only said once.
        expect(page.found?.entries).toBe("search" in input && !after ? count : undefined)
        seen.push(...page.entries.map(({ id }) => id))
        after = page.next ?? undefined
      } while (after !== undefined)
      expect(new Set(seen).size).toBe(count)
      expect(seen).toHaveLength(count)
    }
  })
})

describe("the list after ten years", () => {
  const { watched, sent, rowsRead } = watchD1()
  const read = makeGetEntries({ money: makeMoneyReader(watched) })
  const page = (input: Asked) => read(asked.parse(input), contextOf())
  let accountId: string
  beforeAll(async () => {
    const app = await openTenYears()
    accountId = (await app.lists()).accounts[0]?.id ?? ""
  })

  it.each<[string, () => Asked]>([
    ["everything", () => ({})],
    ["expenses", () => ({ show: "out" })],
    ["income", () => ({ show: "in" })],
    ["transfers", () => ({ show: "move" })],
    ["one account", () => ({ show: accountId })],
  ])("reads only its page of %s, at the start and far down", async (_, input) => {
    expect(tenYears).toBeGreaterThan(10_000)
    let after: string | null = null
    for (const place of ["first", "second", `2020-06-15/1/${entryBack(1)}`]) {
      if (place.includes("/")) after = place
      sent.length = 0
      const { entries, next } = await page({ ...input(), ...(after !== null && { after }) })
      expect(entries).toHaveLength(40)
      // One more than the page, and one more for a second part that is read beside the first.
      expect(await rowsRead(), place).toBeLessThanOrEqual(43)
      after = next
    }
  })

  it("looks at each entry once for a search, and never puts its words into the statement", async () => {
    sent.length = 0
    const { found } = await page({ search: "Lunch ₹200" })
    expect(found?.entries).toBeGreaterThan(0)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.sql).not.toMatch(/lunch|200/i)
    expect(sent[0]?.values).toContain("lunch")
    expect(sent[0]?.values.length).toBeLessThanOrEqual(90)
    expect(await rowsRead()).toBeLessThan(tenYears * 2.2)
  })
})
