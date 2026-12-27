import {
  type BalanceCheck,
  countsAfter,
  type Entry,
  entryFrom,
  type EntryInput,
} from "@/modules/money/domain"
import type { MoneySnapshot } from "./snapshot"

/** The server gives an entry that is new somewhere its own time, which is later than any check. */
const afterEveryCheck = Number.MAX_SAFE_INTEGER

/** What is known of the checks when an entry is stored. */
export const knownFrom = ({ accounts, cards }: Pick<MoneySnapshot, "accounts" | "cards">) => ({
  now: afterEveryCheck,
  checksOf: (id: string) => [
    ...accounts.filter(({ account }) => account.id === id).map(({ check }) => check),
    ...cards.filter(({ accountId }) => accountId === id).flatMap(({ looks }) => looks),
  ],
})

/**
 * Whether "Was this before you checked?" changes what an account holds, by the same rule that counts
 * the entry. Where it does not, nothing is asked.
 */
export function isAskedOf(
  check: BalanceCheck,
  entry: EntryInput,
  before: Omit<Entry, "goalId"> | null,
  snapshot: Pick<MoneySnapshot, "accounts" | "cards">,
): boolean {
  const countsIfHeld = (isHeld: boolean) => {
    const answered = { ...entry, beforeCheck: isHeld, toBeforeCheck: isHeld }
    return countsAfter(check, { ...entryFrom(answered, before, knownFrom(snapshot)), goalId: null })
  }
  return countsIfHeld(false) && !countsIfHeld(true)
}
