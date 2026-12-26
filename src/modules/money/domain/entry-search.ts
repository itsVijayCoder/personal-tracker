import type { Entry } from "./entry"
import { nameKey } from "./name"
import type { Category, StoredAccount } from "./stored"

/** Every word is a few bound values in one statement, and a statement has only so many. */
const mostWords = 4

/** One word of a search, in each way in which it can be found. */
export interface SearchWord {
  /** As names are compared. */
  key: string
  /** As it was typed, for a note in letters that a database does not make small. */
  typed: string
  /** The digits of an amount, or null when it is none. */
  amount: string | null
  /** It stands for refunds, which have no name of their own. */
  isRefund: boolean
}

/** `₹1,570.00` is found as `1570`, and nothing with a letter is an amount. */
function amountIn(word: string): string | null {
  const digits = word.replace(/[₹,]/g, "").replace(/\.0*$/, "")
  return /^\d*\.?\d+$/.test(digits) ? digits : null
}

/** What somebody searches for. Each word has to be found somewhere in an entry. */
export function searchFor(text: string): readonly SearchWord[] {
  const typed = text.normalize("NFC").split(/\s+/)
  const words = [...typed.slice(0, mostWords - 1), typed.slice(mostWords - 1).join(" ")]
  return words.flatMap((word) => {
    const key = nameKey(word)
    return key === ""
      ? []
      : [
          {
            key,
            typed: word.trim(),
            amount: amountIn(key),
            isRefund: key.length > 2 && "refund".startsWith(key),
          },
        ]
  })
}

/** An amount as digits are searched in it: `570`, or `570.50`. */
export function digitsOf(paise: number): string {
  const rest = paise % 100
  const rupees = String((paise - rest) / 100)
  return rest === 0 ? rupees : `${rupees}.${String(rest).padStart(2, "0")}`
}

/** The database only makes the letters from A to Z small in a note. */
const small = (note: string) => note.replace(/[A-Z]/g, (letter) => letter.toLowerCase())

/** Whether a search finds an entry by its note, category, accounts or, if it may, its amount. */
export function isFound(
  entry: Entry,
  words: readonly SearchWord[],
  {
    accounts,
    categories,
    byAmount,
  }: {
    accounts: readonly Pick<StoredAccount, "id" | "nameKey">[]
    categories: readonly Pick<Category, "id" | "nameKey" | "parentId">[]
    byAmount: boolean
  },
): boolean {
  const category = categories.find(({ id }) => id === entry.categoryId)
  const main = categories.find(({ id }) => id === category?.parentId)
  const sides = accounts.filter(({ id }) => id === entry.accountId || id === entry.toAccountId)
  const names = [category, main, ...sides].flatMap((one) => one?.nameKey ?? [])
  return words.every(
    ({ key, typed, amount, isRefund }) =>
      small(entry.note).includes(key) ||
      entry.note.includes(typed) ||
      names.some((name) => name.includes(key)) ||
      (isRefund && entry.kind === "back") ||
      (byAmount && amount !== null && digitsOf(entry.amount).includes(amount)),
  )
}
