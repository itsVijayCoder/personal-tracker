import type { MoneyLists } from "@/modules/money/domain"
import { invariant } from "@/shared/invariant"
import type { Paise } from "@/shared/money"
import type { Draft } from "./draft"
import { amountOf } from "./keypad"

/** What became of an entry, once it is stored. */
export function savedText(
  { mode, keypad, categoryId, accountId, editing }: Draft,
  { accounts, categories }: MoneyLists,
  write: (amount: Paise) => string,
): string {
  if (editing !== null) return "Entry changed"
  const { amount } = amountOf(keypad)
  invariant(amount !== null, "an entry that was saved without an amount")
  const category = categories.find(({ id }) => id === categoryId)
  const main = categories.find(({ id }) => id === category?.parentId) ?? category
  const [what, where] =
    mode === "out"
      ? ["saved to", main?.name]
      : ["added to", accounts.find(({ id }) => id === accountId)?.name]
  return where === undefined ? `${write(amount)} saved` : `${write(amount)} ${what} ${where}`
}
