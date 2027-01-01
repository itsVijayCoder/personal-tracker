import { type Item, stillHappens } from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import { onClosedText } from "../domain"
import { storedAfter } from "./after"
import { billsWaitingFor } from "./cards"
import { factsOf } from "./facts"
import type { MoneyRows, StoredLists } from "./ports"

/**
 * What is planned, and leaves from or goes to an account that is closed: the sentence for each. It is
 * another one for an account that was open before.
 */
function onClosed(
  stored: StoredLists,
  before: StoredLists,
  today: DateKey,
): ReadonlyMap<string, string> {
  const closed = new Map(
    stored.accounts.flatMap(({ id, name, closedAt }) => (closedAt === null ? [] : [[id, name]])),
  )
  const open = new Set(before.accounts.flatMap((one) => (one.closedAt === null ? [one.id] : [])))
  const said = new Map<string, string>()
  const add = (key: string, name: string, id: string | null, goesTo = false) => {
    const account = closed.get(id ?? "")
    if (id === null || account === undefined) return
    said.set(`${key} ${id}`, onClosedText(name, { account, goesTo, closes: open.has(id) }))
  }
  const touches = ({ accountId, toAccountId }: Pick<Item, "accountId" | "toAccountId">) =>
    closed.has(accountId) || closed.has(toAccountId ?? "")

  for (const { id, name, paidFromId } of stored.accounts) {
    if (!closed.has(id)) add(id, name, paidFromId)
  }
  for (const { card, paidFromId } of billsWaitingFor(stored, (id) => closed.has(id), today)) {
    if (!closed.has(card.id)) add(`${card.id} bill`, `the bill of ${card.name}`, paidFromId)
  }
  // Most of the time there is none, and then nothing is worked out.
  if (stored.items.some((item) => item.status === "active" && touches(item))) {
    for (const state of factsOf(stored, today).items) {
      const { id, name, entryKind, accountId, toAccountId } = state.item
      if (!touches(state.item) || !stillHappens(state, today)) continue
      add(id, name, accountId, entryKind === "in")
      add(id, name, toAccountId, true)
    }
  }
  return said
}

/**
 * Says what a change would leave planned on an account that is closed: it would go out of there, or
 * into it, by itself. What was so before does not keep anybody from changing something else.
 */
export function newOnClosed(
  before: StoredLists,
  after: StoredLists,
  today: DateKey,
): string | undefined {
  const now = onClosed(after, before, today)
  if (now.size === 0) return undefined
  const known = onClosed(before, before, today)
  return [...now].find(([key]) => !known.has(key))?.[1]
}

/** Refuses it. Everything that is stored of money and can do so asks here, and nowhere else. */
export function refuseOnClosed(...given: Parameters<typeof newOnClosed>): void {
  const text = newOnClosed(...given)
  if (text !== undefined) throw new AppError("rule", text)
}

/** For what is stored by itself, with nothing else that follows from it. */
export const refuseOnClosedOf = (
  stored: StoredLists,
  changes: readonly Change<MoneyRows>[],
  today: DateKey,
): void => {
  refuseOnClosed(stored, storedAfter(stored, changes, today), today)
}
