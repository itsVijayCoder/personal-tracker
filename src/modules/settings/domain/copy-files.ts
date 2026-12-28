import type { EntryKind } from "@/modules/money/domain"
import type { Paise } from "@/shared/money"
import type { Copy } from "./export"

/** All of it as text that can be read back. */
export const asJson = (copy: Copy, savedAt: number): string =>
  JSON.stringify({ app: "Personal tracker", format: 1, savedAt, tables: copy }, null, 1)

const kindInWords: Record<EntryKind, string> = {
  out: "Expense",
  in: "Income",
  back: "Refund",
  move: "Transfer",
}
const titles = ["Date", "Type", "Amount", "Account", "To", "Category", "Smaller category", "Note"]

/**
 * A spreadsheet takes a cell that begins like this for a formula and runs it, also between quotes.
 * An apostrophe in front makes it text.
 */
const looksLikeFormula = /^[=+\-@\t\r\n]/

/** Something that a person has written, whatever is in it. */
const text = (written: string): string => {
  const safe = looksLikeFormula.test(written) ? `'${written}` : written
  return `"${safe.replaceAll('"', '""')}"`
}
/** Digits and a point, for the spreadsheet to add up. */
const rupees = (amount: Paise): string =>
  `${String(Math.floor(amount / 100))}.${String(amount % 100).padStart(2, "0")}`

/** One line for each entry, the oldest first. */
export function asCsv({
  accounts,
  categories,
  transactions,
}: Copy<"accounts" | "categories" | "transactions">): string {
  const accountNames = new Map(accounts.map(({ id, name }) => [id, name]))
  const known = new Map(categories.map((category) => [category.id, category]))
  const nameOf = (id: string | null) => (id === null ? "" : (accountNames.get(id) ?? ""))

  const lines = transactions
    .toSorted((a, b) => (a.date === b.date ? a.enteredAt - b.enteredAt : a.date < b.date ? -1 : 1))
    .map(({ date, kind, amount, accountId, toAccountId, categoryId, note }) => {
      const own = categoryId === null ? undefined : known.get(categoryId)
      const main = own?.parentId == null ? own : known.get(own.parentId)
      return [
        ...[date, kindInWords[kind], rupees(amount)],
        ...[nameOf(accountId), nameOf(toAccountId)].map(text),
        ...[main?.name ?? "", own === main ? "" : (own?.name ?? "")].map(text),
        text(note),
      ].join(",")
    })
  // The mark at the start tells Excel that this is UTF-8.
  return ["\uFEFF" + titles.join(","), ...lines, ""].join("\r\n")
}
