import type { MoneyLists } from "@/modules/money/domain"
import { isAskedOf, type MoneySnapshot } from "@/modules/timeline/domain"
import { type Draft, goalOf } from "./draft"

/**
 * The sides of an entry for which "Was this before you checked?" changes what their account holds.
 *
 * An account that the figures do not know yet was just added. Its balance was typed today.
 */
export function askedAbout(
  draft: Draft,
  snapshot: Pick<MoneySnapshot, "accounts" | "cards" | "today">,
  lists: { accounts: readonly Pick<MoneyLists["accounts"][number], "id" | "name">[] },
): readonly { side: "from" | "to"; account: { id: string; name: string } }[] {
  const { id, mode, accountId, date, note, categoryId, editing } = draft
  const toAccountId = goalOf(draft)
  if (accountId === null || accountId === toAccountId) return []
  const entry = {
    ...{ id, version: 0, accountId, toAccountId, date, note, categoryId },
    kind: toAccountId === null ? mode : "move",
    // How much it is makes no difference here, and may not be typed yet.
    amount: 1,
    ...{ beforeCheck: false, toBeforeCheck: false },
  }
  const sides = [
    { side: "from", id: accountId },
    { side: "to", id: toAccountId },
  ] as const
  return sides.flatMap(({ side, id: at }) => {
    const state = snapshot.accounts.find(({ account }) => account.id === at)
    if (state === undefined) {
      const added = lists.accounts.find((account) => account.id === at)
      return added !== undefined && date === snapshot.today ? [{ side, account: added }] : []
    }
    return isAskedOf(state.check, entry, editing, snapshot)
      ? [{ side, account: state.account }]
      : []
  })
}
