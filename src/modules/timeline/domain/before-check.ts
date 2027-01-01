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
 * What a form knew of the checks when it asked about them. Nothing where the figures do not know one
 * of its accounts yet, which was just added on this device.
 */
export function seenChecks(
  { accounts }: Pick<MoneySnapshot, "accounts">,
  { accountId, toAccountId }: Pick<EntryInput, "accountId" | "toAccountId">,
): Pick<EntryInput, "seenCheck"> {
  const isKnown = (id: string | null) =>
    id === null || accounts.some(({ account }) => account.id === id)
  return isKnown(accountId) && isKnown(toAccountId)
    ? { seenCheck: Math.max(0, ...accounts.map(({ check }) => check.checkedAt)) }
    : {}
}

/**
 * Whether "Was this before you checked?" changes what an account holds, by the same rule that counts
 * the entry. Where it does not, nothing is asked.
 */
export function isAskedOf(
  check: BalanceCheck,
  entry: EntryInput,
  before: Entry | null,
  snapshot: Pick<MoneySnapshot, "accounts" | "cards">,
): boolean {
  const countsIfHeld = (isHeld: boolean) => {
    const answered = { ...entry, beforeCheck: isHeld, toBeforeCheck: isHeld }
    return countsAfter(check, entryFrom(answered, before, knownFrom(snapshot)))
  }
  return countsIfHeld(false) && !countsIfHeld(true)
}
