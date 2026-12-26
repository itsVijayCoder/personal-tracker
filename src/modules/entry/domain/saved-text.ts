import { type MoneyLists, transferName } from "@/modules/money/domain"
import { invariant } from "@/shared/invariant"
import type { Paise } from "@/shared/money"
import type { Draft } from "./draft"
import { amountOf } from "./keypad"

/** What became of an entry, once it is stored. */
export function savedText(
  { mode, keypad, categoryId, accountId, toAccountId, payer, editing }: Draft,
  { accounts, people, categories }: MoneyLists,
  write: (amount: Paise) => string,
): string {
  if (editing !== null) return "Entry changed"
  const { amount } = amountOf(keypad)
  invariant(amount !== null, "an entry that was saved without an amount")
  const sideOf = (id: string | null) => [...accounts, ...people].find((one) => one.id === id)
  if (mode === "move") {
    const [from, to] = [sideOf(accountId), sideOf(toAccountId)]
    const name = from && to ? ` ${transferName(from, to)}` : ""
    return `${write(amount)} moved.${name}`
  }
  const friend = mode === "out" && payer !== null ? sideOf(payer.personId) : undefined
  if (friend !== undefined) return `${write(amount)} to get back from ${friend.name}`
  const category = categories.find(({ id }) => id === categoryId)
  const main = categories.find(({ id }) => id === category?.parentId) ?? category
  const [what, where] =
    mode === "out" ? ["saved to", main?.name] : ["added to", sideOf(accountId)?.name]
  return where === undefined ? `${write(amount)} saved` : `${write(amount)} ${what} ${where}`
}
