import { type Entry, paysTheSame } from "@/modules/money/domain"
import { type MoneySnapshot, sidesIn, withEntry } from "@/modules/timeline/domain"
import { billsOn } from "./bill-offers"
import { type Draft, goalOf, kindOf } from "./draft"
import type { Say } from "./say"

/**
 * The item that a stored entry stops paying, as it is deleted or becomes something else. Somebody
 * has to say what becomes of that date. Null when there is no such question.
 */
export function letsGo(
  draft: Draft,
  snapshot: Pick<MoneySnapshot, "accounts" | "items">,
  { isDeleted }: { isDeleted: boolean },
): { name: string; isIncome: boolean } | null {
  const { items } = snapshot
  const { editing, accountId } = draft
  if (editing === null || editing.itemId === null) return null
  const after = {
    ...{ kind: kindOf(draft), accountId: accountId ?? editing.accountId },
    toAccountId: goalOf(draft),
  }
  if (!isDeleted && paysTheSame(editing, after, sidesIn(snapshot).isPerson)) return null
  // What it paid a part of just has more left.
  const isPart = items.some(({ plan }) => plan?.parts.some(({ id }) => id === editing.id))
  const isWhole = items.some(({ settlements }) =>
    settlements.some(({ transactionId }) => transactionId === editing.id),
  )
  if (isPart && !isWhole) return null
  // One that ended long ago is not among the facts any more.
  const name = items.find(({ item }) => item.id === editing.itemId)?.item.name ?? "what it paid"
  return { name, isIncome: editing.kind === "in" }
}

/**
 * What becomes of the bill of a card when a payment of it is taken back, is less or goes elsewhere:
 * the app takes it as paid again, it waits for a person, or the next bill has it when that one is
 * out. Empty when nothing of that happens.
 */
export function billAfter(
  [before, after]: readonly [MoneySnapshot, MoneySnapshot],
  paid: Entry,
  { day }: Pick<Say, "day">,
): string {
  if (paid.kind !== "move" || paid.toAccountId === null) return ""
  const now = billsOn(after, paid.toAccountId)
  const was = new Map(billsOn(before, paid.toAccountId).map((one) => [one.statementDate, one]))
  const isUntaken = now.some((one) => one.taken === 0 && was.get(one.statementDate)?.taken)
  for (const { statementDate, dueDate, taken, left } of now) {
    const old = was.get(statementDate)
    if (old === undefined) continue
    if (taken > 0 && old.taken === 0) return `The bill due ${day(dueDate)} is taken as paid again`
    if (left <= old.left) continue
    if (dueDate < before.today) return `The bill due ${day(dueDate)} waits until you pay it`
    if (isUntaken) return `What it paid is on the bill due ${day(dueDate)} now`
  }
  return ""
}

/** The same in the words that follow on "Entry deleted". */
export function deletedText(snapshot: MoneySnapshot, before: Entry, say: Pick<Say, "day">): string {
  const bill = billAfter([snapshot, withEntry(snapshot, { before })], before, say)
  return bill === "" ? "Entry deleted" : `Entry deleted. ${bill}`
}
