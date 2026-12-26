import { type MoneyLists, transferName } from "@/modules/money/domain"
import { everyText } from "@/modules/timeline/domain"
import { invariant } from "@/shared/invariant"
import type { DateKey } from "@/shared/date"
import type { Draft } from "./draft"
import type { Say } from "./effect-text"
import { amountOf } from "./keypad"
import { isPlanned, toItem } from "./planned"

/** What became of an entry, once it is stored. */
export function savedText(
  draft: Draft,
  lists: MoneyLists,
  { amount, day, today }: Say & { today: DateKey },
): string {
  if (draft.editing !== null) return "Entry changed"
  if (!isPlanned(draft, today)) return ofEntry(draft, lists, amount)
  const { name, rule, startsOn, entry } = toItem(draft, lists, today)
  const every = everyText(rule)
  if (entry !== undefined) return `${ofEntry(draft, lists, amount)}. Repeats ${every ?? ""}`
  return `${name} added for ${day(startsOn)}${every === null ? "" : `, then ${every}`}`
}

function ofEntry(
  { mode, keypad, categoryId, accountId, toAccountId, payer }: Draft,
  { accounts, people, categories }: MoneyLists,
  write: Say["amount"],
): string {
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
