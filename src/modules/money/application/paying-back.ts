import { paidSooner, type PayingBack } from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import { addDays } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import type { Context } from "@/shared/use-case"
import { stateOf } from "./items"
import { accountStates } from "./listed"
import type { MoneyRows, StoredLists } from "./ports"
import { settlementChange } from "./settlements"

type Changes = Change<MoneyRows>[]

const rowIn = ({ items }: StoredLists, id: string) => {
  const row = items.find((one) => one.id === id)
  invariant(row !== undefined, "something planned that is not stored")
  return row
}

/** Nothing of it is due any more, also not on the days that are over. */
export function endWholly(
  stored: StoredLists,
  { item: { id }, waiting, next }: Pick<PayingBack, "waiting" | "next"> & { item: { id: string } },
  context: Context,
): Changes {
  const row = rowIn(stored, id)
  const known = stored.settlements.filter(({ itemId }) => itemId === id)
  const skipped = waiting.map((date) => {
    const before = known.find((one) => one.date === date) ?? null
    const settled = { date, result: "skipped", transactionId: null } as const
    return settlementChange(stored, row, before, settled, context)
  })
  if (next === null) return skipped
  // One that has no past at all is deleted, as when somebody ends it by hand.
  const hasPast = known.length > 0 || waiting.length > 0 || row.startsOn <= context.today
  return [
    ...skipped,
    hasPast
      ? { op: "update", table: "items", before: row, after: { ...row, endsOn: addDays(next, -1) } }
      : { op: "delete", table: "items", before: row },
  ]
}

/**
 * What was planned once to pay somebody back, once less is open with them: it goes down to what is
 * left, or ends. `after` is what is stored then, with the items.
 */
export function paidBackSooner(stored: StoredLists, after: StoredLists, context: Context): Changes {
  const { today } = context
  const peopleIn = (lists: StoredLists) =>
    accountStates(
      { ...lists, accounts: lists.accounts.filter(({ holder }) => holder === "person") },
      today,
    )
  const [before, now] = [peopleIn(stored), peopleIn(after)]
  const held = new Map(now.map(({ account, balance }) => [account.id, balance]))
  if (before.every(({ account, balance }) => held.get(account.id) === balance)) return []
  const plannedIn = (lists: StoredLists) =>
    lists.items.filter(({ status }) => status === "active").map((row) => stateOf(lists, row, today))

  return paidSooner(
    { accounts: before, items: plannedIn(stored), today },
    { accounts: now, items: plannedIn(after) },
  ).flatMap((one): Changes => {
    if (one.pays === 0) return endWholly(after, one, context)
    const row = rowIn(after, one.item.id)
    return [{ op: "update", table: "items", before: row, after: { ...row, amount: one.pays } }]
  })
}
