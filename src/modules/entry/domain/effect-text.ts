import { behaviourOf, type Entry, entryFrom } from "@/modules/money/domain"
import { type MoneySnapshot, safeToSpend, withEntry } from "@/modules/timeline/domain"
import type { Paise } from "@/shared/money"
import { type Draft, toEntry } from "./draft"
import { amountOf } from "./keypad"

type Write = (amount: Paise) => string

/** The server gives a new entry its own time, which is later than any check. */
const afterEveryCheck = Number.MAX_SAFE_INTEGER

function entryOf(draft: Draft): Entry | null {
  const { mode, keypad, categoryId, accountId, toAccountId, payer, editing } = draft
  const { amount, problem } = amountOf(keypad)
  if (amount === null || problem !== null || accountId === null) return null
  if (mode === "move" ? toAccountId === null : categoryId === null) return null
  if (mode === "out" && payer?.personId === null) return null
  const goalId = editing?.goalId ?? null
  return { ...entryFrom(toEntry(draft), editing, afterEveryCheck), goalId }
}

/** Who owes whom once it is stored. */
function betweenYou(name: string, balance: Paise, write: Write): string {
  if (balance === 0) return `This settles it with ${name}.`
  return balance > 0
    ? `${name} will owe you ${write(balance)}.`
    : `You will owe ${name} ${write(-balance)}.`
}

/** What a transfer means, from what its two sides hold afterwards. */
function meaningOf(entry: Entry, { accounts }: MoneySnapshot, write: Write): string | null {
  const [from, to] = [entry.accountId, entry.toAccountId].map((id) =>
    accounts.find(({ account }) => account.id === id),
  )
  if (from === undefined || to === undefined) return null
  if (to.account.holder === "person") return betweenYou(to.account.name, to.balance, write)
  if (from.account.holder === "person") return betweenYou(from.account.name, from.balance, write)
  return behaviourOf(to.account.behaviour).whenReached(write(Math.max(0, -to.balance)))
}

/** Whether a new entry takes more from an account than there is in it. */
function tooLittleIn(
  { accountId }: Entry,
  [before, after]: readonly [MoneySnapshot, MoneySnapshot],
  write: Write,
): string | null {
  const stateIn = ({ accounts }: MoneySnapshot) =>
    accounts.find(({ account }) => account.id === accountId)
  const [state, then] = [stateIn(before), stateIn(after)]
  if (state === undefined || then === undefined || state.account.holder === "person") return null
  const { account, balance } = state
  // One from before the last check takes nothing any more.
  const takes = then.balance < balance
  if (!takes || behaviourOf(account.behaviour).owes || then.balance >= 0) return null
  return `${account.name} shows only ${write(balance)}.`
}

/**
 * What an entry will do, in a sentence or two, before it is saved: what it means, and what is safe
 * to spend then. Of an entry that is changed, only the change. Empty while something is missing,
 * or not known.
 */
export function effectText(snapshot: MoneySnapshot, draft: Draft, write: Write): string {
  const entry = entryOf(draft)
  if (entry === null) return ""
  // One that was just made is not in the facts before it is stored.
  const known = new Set(snapshot.accounts.map(({ account }) => account.id))
  if ([entry.accountId, entry.toAccountId].some((id) => id !== null && !known.has(id))) return ""
  const { editing } = draft
  const after = withEntry(snapshot, { ...(editing && { before: editing }), after: entry })
  const [before, now] = [safeToSpend(snapshot), safeToSpend(after)]
  const meaning = meaningOf(entry, after, write)
  const same = meaning === null ? "Safe to spend stays the same." : null
  const parts = [
    editing === null ? tooLittleIn(entry, [snapshot, after], write) : null,
    meaning,
    // Below zero it stays ₹0, which is not the same when more is missing.
    before.raw === now.raw ? same : `Safe to spend: ${write(now.amount)}.`,
  ]
  return parts.filter((part) => part !== null).join(" ")
}
