import { payingBack } from "@/modules/timeline/domain"
import { movedVersion } from "@/shared/commit"
import type { Context, UseCase } from "@/shared/use-case"
import type { EntryInput, EntrySaved, SettlePersonInput } from "../domain"
import { entryChange } from "./after"
import { factsOf } from "./facts"
import { accountStates } from "./listed"
import type { StoredLists } from "./ports"
import { gone } from "./rows"
import { entryToStore, type EntryPorts } from "./save-entry"
import { endWholly } from "./settlements"
import { nothingStored, storeMoney } from "./store"

/** What is open with a person, in the lists as they are now. */
function openWith(stored: StoredLists, personId: string, { today }: Pick<Context, "today">) {
  const found = accountStates(stored, today).find(({ account }) => account.id === personId)
  if (found?.account.holder !== "person") throw gone()
  const { items } = factsOf(stored, today)
  const { account, balance } = found
  return {
    person: account,
    balance,
    planned: payingBack({ items, today }, { id: account.id, balance }),
  }
}

/** The planned payments as somebody saw them, in any order. */
const asSeen = (ends: SettlePersonInput["ends"]): string =>
  ends
    .map(({ itemId, due, amount }) => `${itemId} ${due} ${String(amount)}`)
    .toSorted()
    .join()

/**
 * "Call it even": what a person owes you becomes an expense, and what you owe them income, so that
 * nothing is open. It pays what was planned once. What repeats would turn the balance round, so it ends
 * in the same change, and one Undo takes back both.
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
    const ended = planned.flatMap((one) => {
      const row = stored.items.find((item) => item.id === one.item.id && item.since === null)
      return row === undefined ? [] : endWholly(stored, row, one, context)
    })
    const changes = [...ended, entryChange({ before, after })]
    return storeMoney({ commit }, stored, { changes, from, label: person.name }, context)
  }
