import { describe, expect, it } from "vitest"
import {
  accountRow,
  categoryOf,
  categoryRow,
  entryRow,
  idOf,
  startCategories,
} from "../../../../tests/fixtures/lists"
import { asCsv, asJson, type Copy, ownTables } from "."

const lunch = categoryRow("Lunch", { parentId: categoryOf("Food").id })
const lists = {
  accounts: [accountRow("Main bank"), accountRow("Cash, in the drawer")],
  categories: [...startCategories, lunch],
}
type Entries = Copy<"transactions">["transactions"]
const csv = (transactions: Entries) => asCsv({ ...lists, transactions })
const main = { accountId: idOf("Main bank") }

/** Reads it as a spreadsheet does: quotes hold commas, line breaks and doubled quotes. */
function cellsOf(file: string): string[][] {
  const lines: string[][] = [[]]
  for (const [, quoted, plain = "", end] of file
    .replace(/^\uFEFF/, "")
    .matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n)/g)) {
    lines.at(-1)?.push(quoted?.replaceAll('""', '"') ?? plain)
    if (end === "\r\n") lines.push([])
  }
  return lines.slice(0, -1)
}
const noteOf = (note: string) => cellsOf(csv([entryRow("Move", { ...main, note })]))[1]?.at(-1)

describe("a spreadsheet of the entries", () => {
  it("has one line for each entry, the oldest first, and nothing of the app's own", () => {
    const file = csv([
      entryRow("Lunch", {
        ...{ ...main, kind: "move", amount: 5_000_00, date: "2026-12-24" },
        ...{ toAccountId: idOf("Cash, in the drawer"), categoryId: null, note: "" },
      }),
      entryRow("Refund", {
        ...{ ...main, kind: "out", amount: 1_23_456_05, date: "2026-12-23" },
        ...{ categoryId: lunch.id, note: "With Meena" },
      }),
      entryRow("Noted", {
        ...{ ...main, kind: "back", amount: 9, date: "2026-12-25" },
        ...{ categoryId: categoryOf("Food").id, note: "" },
      }),
    ])
    expect(cellsOf(file)).toEqual([
      ["Date", "Type", "Amount", "Account", "To", "Category", "Smaller category", "Note"],
      ["2026-12-23", "Expense", "123456.05", "Main bank", "", "Food", "Lunch", "With Meena"],
      ["2026-12-24", "Transfer", "5000.00", "Main bank", "Cash, in the drawer", "", "", ""],
      ["2026-12-25", "Refund", "0.09", "Main bank", "", "Food", "", ""],
    ])
  })

  it("says that it is UTF-8, so that Excel shows a rupee sign and an emoji", () => {
    expect(csv([]).startsWith("\uFEFFDate,")).toBe(true)
    expect(noteOf("Eggs 🥚 for ₹60, மீனா")).toBe("Eggs 🥚 for ₹60, மீனா")
  })

  it.each(['She said "hello"', "one, two", "first\nsecond", "first\r\nsecond", '"', ',"\r\n'])(
    "keeps %j as it was written",
    (note) => {
      expect(noteOf(note)).toBe(note)
    },
  )

  it.each(["=1+1", "+91 98", "-5", "@SUM(A1)", "\t=1", "\r=1", "\n=1", '=HYPERLINK("https://x")'])(
    "makes %j a text that no spreadsheet runs",
    (note) => {
      expect(noteOf(note)).toBe(`'${note}`)
    },
  )

  it("makes the names of accounts and categories safe too", () => {
    const account = accountRow("=Bank")
    const category = categoryRow("@Food")
    const file = asCsv({
      accounts: [account],
      categories: [category],
      transactions: [entryRow("Bought", { accountId: account.id, categoryId: category.id })],
    })
    expect(cellsOf(file)[1]?.slice(3, 6)).toEqual(["'=Bank", "", "'@Food"])
  })
})

describe("a full copy", () => {
  it("says what it is, when it was made and has every table, also an empty one", () => {
    const empty = Object.fromEntries(ownTables.map((name) => [name, []])) as unknown as Copy
    const text = asJson({ ...empty, accounts: lists.accounts }, 1_766_640_600_000)
    expect(JSON.parse(text)).toEqual({
      app: "Personal tracker",
      format: 1,
      savedAt: 1_766_640_600_000,
      tables: { ...empty, accounts: lists.accounts },
    })
  })
})
