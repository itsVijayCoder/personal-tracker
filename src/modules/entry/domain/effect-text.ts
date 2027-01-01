import {
  behaviourOf,
  billOfDay,
  type Entry,
  isBetweenLoans,
  type MoneyLists,
  movesAlike,
} from "@/modules/money/domain"
import {
  everyText,
  type MoneySnapshot,
  safeToSpend,
  sidesIn,
  type SaveItemInput,
  withEntry,
  withItem,
} from "@/modules/timeline/domain"
import type { Paise } from "@/shared/money"
import { type Draft, isPlanned, mayPlan } from "./draft"
import { billsOn, toPay } from "./bill-offers"
import { billAfter, letsGo } from "./let-go"
import type { Answered } from "./match-items"
import { askedOf, entryIn, withPaid } from "./offers"
import { toItem } from "./planned"
import type { Say } from "./say"

type Write = Say["amount"]

/** Who owes whom once it is stored. */
function betweenYou(name: string, balance: Paise, write: Write): string {
  if (balance === 0) return `This settles it with ${name}.`
  return balance > 0
    ? `${name} will owe you ${write(balance)}.`
    : `You will owe ${name} ${write(-balance)}.`
}

/** What is left on the bill that a transfer to a card pays. Null when there was nothing on it. */
function ofBill(entry: Entry, after: MoneySnapshot, { amount: write, day }: Say): string | null {
  const facts = after.cards.find(({ accountId }) => accountId === entry.toAccountId)
  if (facts === undefined) return null
  const bill = billOfDay(billsOn(after, facts.accountId), entry, facts)
  if (bill === undefined) return null
  const without = billsOn(withEntry(after, { before: entry }), facts.accountId)
  const asItWas = without.find(({ statementDate }) => statementDate === bill.statementDate)
  if (asItWas === undefined || toPay(asItWas) === 0) return null
  const which = `the bill due ${day(bill.dueDate)}`
  return bill.left === 0 ? `Pays ${which}.` : `${write(bill.left)} is left on ${which}.`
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

/** What is still planned to be paid back, the way that an entry pays some of it. */
function staysPlanned(entry: Entry, after: MoneySnapshot, { amount: write, day }: Say) {
  const { isPerson } = sidesIn(after)
  const plans = after.items
    .flatMap(({ item }) => (item.since === null || item.amount === 0 ? [] : [item]))
    .filter((item) => movesAlike(entry, { ...item, kind: item.entryKind }, isPerson))
  const days = plans.map(({ startsOn }) => startsOn).toSorted()
  const [next] = days
  if (next === undefined) return null
  const all = write(plans.reduce((sum, { amount }) => sum + amount, 0))
  return `${all} stays planned${days.length > 1 ? ", next" : ""} for ${day(next)}.`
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

/** Why nothing is left to save of what the screen was opened for. */
export const answeredWords: Record<Answered, string> = {
  paid: "This was recorded already. You will find it under All entries.",
  skipped: "This one was skipped already.",
  cleared: "Nothing is owed on this any more.",
  gone: "This is not open any more. Look for it under All entries.",
  // By this very entry, while the screen goes away.
  stored: "",
}

/** When something that lies ahead comes, and how often. */
function whenAhead({ rule, startsOn, trialEnds }: SaveItemInput, day: Say["day"]): string {
  const every = everyText(rule)
  if (every === null) return `On your horizon for ${day(startsOn)}.`
  return trialEnds === null
    ? `E${every.slice(1)} from ${day(startsOn)}.`
    : `Free until ${day(startsOn)}, then ${every}.`
}

/**
 * What a change of an entry does to a loan on which something is owed after all: one that was closed
 * is open again, and a payment that was stopped goes on. From which day only the server knows.
 */
function loanBack(
  { accounts }: MoneyLists,
  { before, after }: Record<"before" | "after", MoneySnapshot>,
  { entry, editing }: { entry: Entry; editing: Entry | null },
): string | null {
  const balanceIn = (facts: MoneySnapshot, id: string) =>
    facts.accounts.find(({ account }) => account.id === id)?.balance ?? 0
  // What a loan gives anew is no correction. What pays it can take the place of more, taken as paid.
  const sides = [editing?.accountId, editing?.toAccountId, entry.toAccountId]
  const back = accounts.find(({ id, closed, loan, payment }) => {
    if (loan === null || !sides.includes(id)) return false
    const now = balanceIn(after, id)
    return closed ? now !== 0 : payment?.stopped === true && now < 0 && now < balanceIn(before, id)
  })
  return back === undefined ? null : `${back.name} is ${back.closed ? "open" : "paid"} again.`
}

/** The snapshot with what an item will do, as if nothing else came of it. */
const withPlan = (snapshot: MoneySnapshot, item: ReturnType<typeof toItem>) =>
  withItem(snapshot, { ...item, seriesId: item.id, goalId: item.goalId ?? null, endsOn: null })

/**
 * What an entry will do, in a sentence or two, before it is saved: what it means, and what is safe
 * to spend then. Of an entry that is changed, only the change. When it stops paying something, what
 * is safe depends on what becomes of that, which is asked last. The same when a loan that was
 * closed is open again, or one whose payment was stopped is paid again. Empty while something is missing, or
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
  if (isPlanned(draft, snapshot.today) && isBetweenLoans(draft, lists.accounts)) return ""

  const { isAsking, match, paysBill, bills, answered } = askedOf(draft, snapshot)
  if (answered !== null) return answeredWords[answered]
  // What it does depends on the answer.
  if (isAsking) return ""

  const item = isPlanned(draft, snapshot.today) ? toItem(draft, lists, snapshot.today) : null
  const paid = isAhead ? snapshot : withPaid(snapshot, { entry, before: editing, match, paysBill })
  const after = item === null ? paid : withPlan(paid, item)
  const [before, now] = [safeToSpend(snapshot), safeToSpend(after)]
  const isForBill = bills.length > 0 && paysBill !== null
  const meaning = isAhead
    ? null
    : ((isForBill ? ofBill(entry, paid, say) : null) ?? meaningOf(entry, after, write))
  const billBefore = editing === null ? "" : billAfter([snapshot, paid], editing, say)
  const stopped = letsGo(draft, snapshot, { isDeleted: false })
  if (stopped !== null) {
    const depends = `Safe to spend depends on what you say about ${stopped.name}.`
    return meaning === null ? depends : `${meaning} ${depends}`
  }
  const back = loanBack(lists, { before: snapshot, after }, { entry, editing })
  if (back !== null) {
    const depends = `${back} Safe to spend depends on its next payment.`
    return meaning === null ? depends : `${meaning} ${depends}`
  }
  const same = meaning === null ? "Safe to spend stays the same." : null
  const parts = [
    editing === null && !isAhead ? tooLittleIn(entry, [snapshot, after], write) : null,
    item !== null && isAhead ? whenAhead(item, day) : null,
    meaning,
    isAhead ? null : staysPlanned(entry, after, say),
    billBefore === "" ? null : `${billBefore}.`,
    // Below zero it stays ₹0, which is not the same when more is missing.
    before.raw === now.raw ? same : `Safe to spend: ${write(now.amount)}.`,
    item === null || isAhead
      ? null
      : repeat === null
        ? `${item.name} on ${day(item.startsOn)}.`
        : `Repeats ${everyText(item.rule) ?? ""}, next on ${day(item.startsOn)}.`,
  ]
  return parts.filter((part) => part !== null).join(" ")
}
