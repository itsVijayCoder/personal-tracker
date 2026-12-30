import { type MoneyLists, transferName } from "@/modules/money/domain"
import { everyText, type MoneySnapshot } from "@/modules/timeline/domain"
import { invariant } from "@/shared/invariant"
import { billAfter } from "./let-go"
import { askedOf, entryIn, withPaid } from "./offers"
import type { Draft } from "./draft"
import { amountOf } from "./keypad"
import { isPlanned, toItem } from "./planned"
import type { Say } from "./say"

/** What became of an entry, once it is stored. */
export function savedText(
  draft: Draft,
  lists: MoneyLists,
  { amount, day, snapshot }: Say & { snapshot: MoneySnapshot },
): string {
  if (draft.editing !== null) {
    const { editing: before, notFor } = draft
    const entry = entryIn(draft, snapshot)
    const after = withPaid(snapshot, { ...askedOf(draft, snapshot), entry, before, notFor })
    const bill = billAfter([snapshot, after], before, { day })
    return bill === "" ? "Entry changed" : `Entry changed. ${bill}`
  }
  const { today } = snapshot
  if (!isPlanned(draft, today)) {
    const { match } = askedOf(draft, snapshot)
    const { amount: paid } = amountOf(draft.keypad)
    return match?.item.entryKind === "out" && paid !== null
      ? `${amount(paid)} paid for ${match.item.name}`
      : ofEntry(draft, lists, amount)
  }
  const { name, rule, startsOn, entry } = toItem(draft, lists, today)
  const every = everyText(rule)
  if (entry !== undefined) {
    const then = every === null ? `${name} on ${day(startsOn)}` : `Repeats ${every}`
    return `${ofEntry(draft, lists, amount)}. ${then}`
  }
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
