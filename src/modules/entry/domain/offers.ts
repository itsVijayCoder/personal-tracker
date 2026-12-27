import {
  assumedLess,
  type Entry,
  entryFrom,
  paysAfterOf,
  paysTheSame,
} from "@/modules/money/domain"
import { knownFrom, type MoneySnapshot, withEntry } from "@/modules/timeline/domain"
import { invariant } from "@/shared/invariant"
import { type Draft, toEntry } from "./draft"
import { amountOf } from "./keypad"
import { billsOn, type Match, matchesOf } from "./match-items"

/** "This is your rent", with what stands as its answer. Null while somebody has to give one. */
export interface Offer {
  match: Match
  answer: "yes" | "no" | null
}

/** The entry that a draft will be, or null while something is missing. */
export function entryIn(draft: Draft, snapshot: MoneySnapshot): Entry | null {
  const { mode, keypad, categoryId, accountId, toAccountId, payer, editing } = draft
  const { amount, problem } = amountOf(keypad)
  if (amount === null || problem !== null || accountId === null) return null
  if (mode === "move" ? toAccountId === null : categoryId === null) return null
  if (mode === "out" && payer?.personId === null) return null
  const entry = entryFrom(toEntry(draft), editing, knownFrom(snapshot))
  // One that becomes something else pays no more what it paid.
  const itemId = editing !== null && paysTheSame(editing, entry) ? entry.itemId : null
  return { ...entry, itemId, goalId: editing?.goalId ?? null }
}

function answerOf({ match: { id, asks, isOn } }: { match: Match }, draft: Draft): Offer["answer"] {
  const { pays, notFor, repeat, paysOff } = draft
  if (pays === id) return "yes"
  if (notFor.includes(id) || !asks) return "no"
  // Something new that repeats, or everything that is owed, is not meant to be this one.
  return isOn && repeat === null && paysOff === null ? "yes" : null
}

/**
 * What the screen asks about an entry, one after another: each stands until it is said not to be
 * what the entry pays. What only shares a word is offered once, and is off.
 *
 * An open bill of a card is no question. Whatever reaches the card is paid of it.
 */
export function offersFor(draft: Draft, snapshot: MoneySnapshot): readonly Offer[] {
  const entry = entryIn(draft, snapshot)
  if (entry === null) return []
  const offers: Offer[] = []
  for (const match of matchesOf(entry, draft.editing, snapshot)) {
    if (match.of === "card-bill" && match.replaces.length === 0) continue
    // Of the dates of one item, only the likeliest is offered.
    if (offers.some((offer) => offer.match.id === match.id)) continue
    const answer = answerOf({ match }, draft)
    const isSecondGuess = offers.some((offer) => !offer.match.asks)
    if (!match.asks && answer === "no" && isSecondGuess) continue
    offers.push({ match, answer })
    if (answer !== "no") break
  }
  return offers
}

export const isAsking = (offers: readonly Offer[]): boolean =>
  offers.some(({ answer }) => answer === null)

/** What the entry pays, as it stands. */
export const chosenIn = (offers: readonly Offer[]): Match | null =>
  offers.find(({ answer }) => answer === "yes")?.match ?? null

/**
 * The figures once an entry is stored, with what it pays: the assumed payment is taken out, the
 * date of an item is settled, and what was assumed for a bill that it corrects goes down with it.
 * Without the entry, how they are before it.
 */
export function withPaid(
  snapshot: MoneySnapshot,
  change: { entry: Entry | null; before: Entry | null; match: Match | null },
): MoneySnapshot {
  const { before, match } = change
  const taken = match?.replaces ?? []
  const open = taken.reduce((all, guess) => withEntry(all, { before: guess }), snapshot)
  if (change.entry === null) return withEntry(open, { ...(before && { before }) })
  const bills = billsOn(open, change.entry.toAccountId ?? change.entry.accountId)
  const paying = match?.of === "card-bill" ? match.statementDate : undefined
  const paysAfter = paysAfterOf(change.entry, before, { bills, assumed: open.assumed }, paying)
  const entry = { ...change.entry, paysAfter }
  invariant(match?.of !== "item" || entry.itemId === null, "an entry that pays two things")
  const paid = withEntry(open, {
    ...(before && { before }),
    after: match?.of === "item" ? { ...entry, itemId: match.id } : entry,
    ...(match?.of === "item" && { due: match.due }),
  })

  const { assumed, today } = snapshot
  const steps = [
    ...taken.map((guess) => ({ before: guess, after: null })),
    { before, after: entry },
  ]
  return assumedLess(snapshot.bills, assumed, { steps, today }).reduce((all, { id, amount }) => {
    const guess = assumed.find((one) => one.id === id)
    if (guess === undefined) return all
    return withEntry(all, { before: guess, ...(amount > 0 && { after: { ...guess, amount } }) })
  }, paid)
}
