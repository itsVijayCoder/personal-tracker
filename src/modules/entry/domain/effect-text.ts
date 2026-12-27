import { behaviourOf, type Entry, type MoneyLists } from "@/modules/money/domain"
import {
  everyText,
  type MoneySnapshot,
  safeToSpend,
  type SaveItemInput,
  withItem,
} from "@/modules/timeline/domain"
import type { Paise } from "@/shared/money"
import { type Draft, mayPlan } from "./draft"
import { letsGo } from "./let-go"
import { openOn } from "./match-items"
import { chosenIn, entryIn, isAsking, offersFor, withPaid } from "./offers"
import { isPlanned, toItem } from "./planned"
import type { Say } from "./say"

type Write = Say["amount"]

/** Who owes whom once it is stored. */
function betweenYou(name: string, balance: Paise, write: Write): string {
  if (balance === 0) return `This settles it with ${name}.`
  return balance > 0
    ? `${name} will owe you ${write(balance)}.`
    : `You will owe ${name} ${write(-balance)}.`
}

/**
 * What a transfer does to the bills of the card that it goes to. It lowers the oldest first, also
 * when nobody thought of a bill.
 */
function ofBill(
  { toAccountId }: Entry,
  [without, after]: readonly [MoneySnapshot, MoneySnapshot],
  { amount: write, day }: Say,
): string | null {
  if (toAccountId === null) return null
  const now = openOn(after, toAccountId)
  for (const { statementDate, dueDate, left: before } of openOn(without, toAccountId)) {
    const left = now.find((bill) => bill.statementDate === statementDate)?.left ?? 0
    if (left === before) continue
    const which = `the bill due ${day(dueDate)}`
    return left === 0 ? `Pays ${which}.` : `${write(left)} is left on ${which}.`
  }
  return null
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

/** When something that lies ahead comes, and how often. */
function whenAhead({ rule, startsOn, trialEnds }: SaveItemInput, day: Say["day"]): string {
  const every = everyText(rule)
  if (every === null) return `On your horizon for ${day(startsOn)}.`
  return trialEnds === null
    ? `E${every.slice(1)} from ${day(startsOn)}.`
    : `Free until ${day(startsOn)}, then ${every}.`
}

/** The snapshot with what an item will do, as if nothing else came of it. */
const withPlan = (snapshot: MoneySnapshot, item: SaveItemInput) =>
  withItem(snapshot, { ...item, seriesId: item.id, goalId: null, endsOn: null })

/**
 * What an entry will do, in a sentence or two, before it is saved: what it means, and what is safe
 * to spend then. Of an entry that is changed, only the change. When it stops paying something, what
 * is safe depends on what becomes of that, which is asked last. Empty while something is missing, or
 * not known.
 */
export function effectText(
  snapshot: MoneySnapshot,
  draft: Draft,
  lists: MoneyLists,
  say: Say,
): string {
  const { amount: write, day } = say
  const entry = entryIn(draft, snapshot)
  if (entry === null) return ""
  // One that was just made is not in the facts before it is stored.
  const known = new Set(snapshot.accounts.map(({ account }) => account.id))
  if ([entry.accountId, entry.toAccountId].some((id) => id !== null && !known.has(id))) return ""
  const { editing, date, repeat } = draft
  const isAhead = date > snapshot.today
  if (isAhead && !mayPlan(draft)) return ""

  const offers = offersFor(draft, snapshot)
  // What it does depends on the answer.
  if (isAsking(offers)) return ""

  const item = isPlanned(draft, snapshot.today) ? toItem(draft, lists, snapshot.today) : null
  const match = chosenIn(offers)
  const paid = isAhead ? snapshot : withPaid(snapshot, { entry, before: editing, match })
  const after = item === null ? paid : withPlan(paid, item)
  const [before, now] = [safeToSpend(snapshot), safeToSpend(after)]
  const without = withPaid(snapshot, { entry: null, before: editing, match })
  const meaning = isAhead
    ? null
    : (ofBill(entry, [without, paid], say) ?? meaningOf(entry, after, write))
  const stopped = letsGo(draft, snapshot, { isDeleted: false })
  if (stopped !== null) {
    const depends = `Safe to spend depends on what you say about ${stopped.name}.`
    return meaning === null ? depends : `${meaning} ${depends}`
  }
  const same = meaning === null ? "Safe to spend stays the same." : null
  const parts = [
    editing === null && !isAhead ? tooLittleIn(entry, [snapshot, after], write) : null,
    item !== null && isAhead ? whenAhead(item, day) : null,
    meaning,
    // Below zero it stays ₹0, which is not the same when more is missing.
    before.raw === now.raw ? same : `Safe to spend: ${write(now.amount)}.`,
    item !== null && repeat !== null && !isAhead
      ? `Repeats ${everyText(item.rule) ?? ""}, next on ${day(item.startsOn)}.`
      : null,
  ]
  return parts.filter((part) => part !== null).join(" ")
}
