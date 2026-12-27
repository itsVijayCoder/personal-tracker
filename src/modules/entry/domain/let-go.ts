import { type Entry, paysTheSame } from "@/modules/money/domain"
import { type MoneySnapshot, withEntry } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import { type Draft, goalOf, kindOf } from "./draft"
import type { Say } from "./effect-text"
import { openOn } from "./match-items"

/**
 * The item that a stored entry stops paying, as it is deleted or becomes something else. Somebody
 * has to say what becomes of that date. Null when there is no such question.
 */
export function letsGo(
  draft: Draft,
  { items }: Pick<MoneySnapshot, "items">,
  { isDeleted }: { isDeleted: boolean },
): { name: string; isIncome: boolean } | null {
  const { editing } = draft
  if (editing === null || editing.itemId === null) return null
  const after = { kind: kindOf(draft), toAccountId: goalOf(draft) }
  if (!isDeleted && paysTheSame(editing, after)) return null
  // One that ended long ago is not among the facts any more.
  const name = items.find(({ item }) => item.id === editing.itemId)?.item.name ?? "what it paid"
  return { name, isIncome: editing.kind === "in" }
}

/** An overdue bill of a card on which more is left than before: nothing settles it but a person. */
function waitingBill(before: MoneySnapshot, after: MoneySnapshot, cardId: string): DateKey | null {
  const was = openOn(before, cardId)
  const waits = openOn(after, cardId).find(({ statementDate, dueDate, left }) => {
    const old = was.find((bill) => bill.statementDate === statementDate)?.left ?? 0
    return dueDate < before.today && left > old
  })
  return waits?.dueDate ?? null
}

/** What has to be known when a payment of a card is taken back, or is less than it was. */
export function waitingText(
  snapshot: MoneySnapshot,
  before: Entry,
  after: Entry | null,
  { day }: Pick<Say, "day">,
): string {
  if (before.kind !== "move" || before.toAccountId === null) return ""
  const now = withEntry(snapshot, { before, ...(after && { after }) })
  const due = waitingBill(snapshot, now, before.toAccountId)
  return due === null ? "" : `. The bill due ${day(due)} waits until you pay it`
}
