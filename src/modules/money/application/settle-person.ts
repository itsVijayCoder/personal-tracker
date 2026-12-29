import { type PayingBack, payingBack } from "@/modules/timeline/domain"
import { type Change, movedVersion } from "@/shared/commit"
import { addDays } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import type { Context, UseCase } from "@/shared/use-case"
import type { EntryInput, EntrySaved, SettlePersonInput } from "../domain"
import { entryChange } from "./after"
import { stateOf } from "./items"
import { accountStates } from "./listed"
import type { MoneyRows, StoredLists } from "./ports"
import { gone } from "./rows"
import { entryToStore, type EntryPorts } from "./save-entry"
import { settlementChange } from "./settlements"
import { nothingStored, storeMoney } from "./store"

type Changes = Change<MoneyRows>[]

/** What is open with a person, in the lists as they are now. */
function openWith(stored: StoredLists, personId: string, { today }: Pick<Context, "today">) {
  const found = accountStates(stored, today).find(({ account }) => account.id === personId)
  if (found?.account.holder !== "person") throw gone()
  const items = stored.items
    .filter(({ status }) => status === "active")
    .map((row) => stateOf(stored, row, today))
  const { account, balance } = found
  return {
    person: account,
    balance,
    planned: payingBack({ items, today }, { id: account.id, balance }),
  }
}

/** Nothing of it is due any more, also not on the days that are over. */
function endWholly(
  stored: StoredLists,
  { item: { id }, waiting, next }: PayingBack,
  context: Context,
): Changes {
  const row = stored.items.find((one) => one.id === id)
  invariant(row !== undefined, "something planned that is not stored")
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

/** The planned payments as somebody saw them, in any order. */
const asSeen = (ends: SettlePersonInput["ends"]): string =>
  ends
    .map(({ itemId, due, amount }) => `${itemId} ${due} ${String(amount)}`)
    .toSorted()
    .join()

/**
 * "Call it even": what a person owes you becomes an expense, and what you owe them income, so that
 * nothing is open. What was planned to pay it back would turn the balance round, so it ends in the
 * same change, and one Undo takes back both.
 */
export const makeSettlePerson =
  ({ money, commit }: EntryPorts): UseCase<SettlePersonInput, EntrySaved> =>
  async ({ id, personId, balance, categoryId, ends, fromGoals: from }, context) => {
    const { today } = context
    const { stored, entry: known } = await money.listsAndEntry(today, id, null)
    const { person, balance: open, planned } = openWith(stored, personId, context)
    const input: EntryInput = {
      ...{ id, version: 0, kind: balance > 0 ? "out" : "in", accountId: personId },
      ...{ toAccountId: null, amount: Math.abs(balance), date: today, note: "", categoryId },
      ...{ beforeCheck: false, toBeforeCheck: false },
    }
    const { before, after, isStored } = entryToStore(stored, known, input, context)
    if (isStored) return nothingStored(stored, [personId], today)
    const now = planned.map(({ item, due }) => ({ itemId: item.id, due, amount: item.amount }))
    if (open !== balance || asSeen(now) !== asSeen(ends)) throw movedVersion()
    const ended = planned.flatMap((one) => endWholly(stored, one, context))
    const changes = [...ended, entryChange({ before, after })]
    return storeMoney({ commit }, stored, { changes, from, label: person.name }, context)
  }
