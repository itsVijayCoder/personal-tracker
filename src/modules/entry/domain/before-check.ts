import { type BalanceCheck, countsAfter, entryFrom, type MoneyLists } from "@/modules/money/domain"
import type { MoneySnapshot } from "@/modules/timeline/domain"
import { type Draft, goalOf } from "./draft"

/** The server gives an entry that is new somewhere its own time, which is later than any check. */
const afterEveryCheck = Number.MAX_SAFE_INTEGER

/** What is known of the checks when an entry is stored. */
export const knownFrom = ({ accounts }: Pick<MoneySnapshot, "accounts">) => ({
  now: afterEveryCheck,
  checkOf: (accountId: string): BalanceCheck | undefined =>
    accounts.find(({ account }) => account.id === accountId)?.check,
})

/**
 * The sides of an entry for which "Was this before you checked?" changes what their account holds,
 * by the same rule that counts it. Nothing else is asked.
 *
 * An account that the figures do not know yet was just added. Its balance was typed today.
 */
export function askedAbout(
  draft: Draft,
  snapshot: Pick<MoneySnapshot, "accounts" | "today">,
  lists: { accounts: readonly Pick<MoneyLists["accounts"][number], "id" | "name">[] },
): readonly { side: "from" | "to"; account: { id: string; name: string } }[] {
  const { id, mode, accountId, date, note, categoryId, editing } = draft
  const toAccountId = goalOf(draft)
  if (accountId === null || accountId === toAccountId) return []
  const countsIn = (check: BalanceCheck, isHeld: boolean) =>
    countsAfter(check, {
      ...entryFrom(
        {
          ...{ id, version: 0, accountId, toAccountId, date, note, categoryId },
          kind: toAccountId === null ? mode : "move",
          // How much it is makes no difference here, and may not be typed yet.
          amount: 1,
          beforeCheck: isHeld,
          toBeforeCheck: isHeld,
        },
        editing,
        knownFrom(snapshot),
      ),
      goalId: null,
    })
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
    return countsIn(state.check, false) && !countsIn(state.check, true)
      ? [{ side, account: state.account }]
      : []
  })
}
