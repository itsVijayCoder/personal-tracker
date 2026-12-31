import {
  billAnswered,
  type Entry,
  entryFrom,
  type MoneyLists,
  paysTheSame,
  reopened,
  withChange,
} from "@/modules/money/domain"
import {
  beforeGiven,
  knownFrom,
  type MoneySnapshot,
  sidesIn,
  withEntry,
} from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import { type BillOffer, billOffersFor, billPaid } from "./bill-offers"
import { amountIn, cardPaid, type Draft, mayNameGoal, openPaid, toEntry } from "./draft"
import { type Answered, type Match, matchesOf, matchOpened } from "./match-items"

/** "This is your rent", with what stands as its answer. Null while somebody has to give one. */
export interface Offer {
  match: Match
  answer: "yes" | "no" | null
}

/** The entry that a draft will be, or null while something is missing. */
export function entryIn(draft: Draft, snapshot: MoneySnapshot): Entry | null {
  const { mode, categoryId, accountId, toAccountId, payer, editing } = draft
  const { amount, problem } = amountIn(draft)
  if (amount === null || problem !== null || accountId === null) return null
  if (mode === "move" ? toAccountId === null : categoryId === null) return null
  if (mode === "out" && payer?.personId === null) return null
  const entry = entryFrom(toEntry(draft), editing, knownFrom(snapshot))
  const { isPerson } = sidesIn(snapshot)
  // One that becomes something else pays no more what it paid.
  const itemId = editing !== null && paysTheSame(editing, entry, isPerson) ? entry.itemId : null
  return { ...entry, itemId }
}

function answerOf({ id, asks, isOn, replaces }: Match, draft: Draft): Offer["answer"] {
  const { pays, notFor, repeat, backOn, openedFor } = draft
  if (pays === id) return "yes"
  if (notFor.includes(id) || !asks) return "no"
  // Something new that repeats or comes back, or everything that is owed, is not meant to be this
  // one.
  const isAllOwed =
    cardPaid(draft) !== null ||
    (replaces.length > 0 && openPaid(draft)?.openId === draft.toAccountId && openedFor === null)
  return isOn && repeat === null && backOn === null && !isAllOwed ? "yes" : null
}

/**
 * What the screen asks about an entry, one after another: each stands until it is said not to be
 * what the entry pays. What only shares a word is offered once, and is off.
 */
function itemOffersFor(
  entry: Entry,
  draft: Draft,
  snapshot: MoneySnapshot,
  opened: Match | null,
): readonly Offer[] {
  const offers: Offer[] = []
  // What pays off a plan is nothing else.
  const isPlan = snapshot.plans.some(({ id }) => id === openPaid(draft)?.openId)
  const others = isPlan ? [] : matchesOf(entry, draft.editing, snapshot)
  for (const match of opened === null ? others : [opened, ...others]) {
    // Of the dates of one item, only the likeliest is offered.
    if (offers.some((offer) => offer.match.id === match.id)) continue
    const answer = answerOf(match, draft)
    const isSecondGuess = offers.some((offer) => !offer.match.asks)
    if (!match.asks && answer === "no" && isSecondGuess) continue
    offers.push({ match, answer })
    if (answer !== "no") break
  }
  return offers
}

/** All that the screen asks about an entry, and what the answers come to. */
export interface Asked {
  offers: readonly Offer[]
  bills: readonly BillOffer[]
  /** Somebody has to give an answer first. */
  isAsking: boolean
  /** What the entry pays, as it stands. */
  match: Match | null
  /** The bill of a card that it pays, or null for none. Undefined when nobody was asked. */
  paysBill: DateKey | null | undefined
  /** What the screen was opened for is not open any more, so there is nothing left to save. */
  answered: Answered | null
}

const nothingAsked: Asked = {
  ...{ offers: [], bills: [], isAsking: false, match: null, paysBill: undefined, answered: null },
}

/** First what it is, then which bill of its card it pays. */
export function askedOf(draft: Draft, snapshot: MoneySnapshot): Asked {
  const entry = entryIn(draft, snapshot)
  if (entry === null) return nothingAsked
  const { openedFor, editing, notFor } = draft
  const opened = openedFor && editing === null ? matchOpened(entry, openedFor, snapshot) : null
  if (typeof opened === "string" && !notFor.includes(openedFor?.itemId ?? "")) {
    return { ...nothingAsked, answered: opened }
  }
  const isOpen = typeof opened !== "string"
  const offers = itemOffersFor(entry, draft, snapshot, isOpen ? opened : null)
  if (offers.some(({ answer }) => answer === null)) {
    return { ...nothingAsked, offers, isAsking: true }
  }
  const match = offers.find(({ answer }) => answer === "yes")?.match ?? null
  const typed = { entry, before: replacedBy(draft.editing, match) }
  const bills = billOffersFor(draft.bills, typed, snapshot)
  const isAsking = bills.some(({ answer }) => answer === null)
  const paysBill = billPaid(bills, typed, snapshot)
  return { ...nothingAsked, offers, bills, isAsking, match, paysBill }
}

/**
 * Fills in the goal of what it pays, until somebody picks one. An entry that is not complete yet
 * keeps the goal that it had, as nobody can tell what it will pay.
 */
export function withGoal(
  draft: Draft,
  { lists, snapshot }: { lists: Pick<MoneyLists, "accounts">; snapshot: MoneySnapshot },
): Draft {
  if (draft.goalChosen || entryIn(draft, snapshot) === null) return draft
  const goalId = askedOf(draft, snapshot).match?.item.goalId ?? null
  return { ...draft, goalId: mayNameGoal(draft, lists) ? goalId : null }
}

/** The entries that a new one takes the place of. */
const replacedBy = (before: Entry | null, match: Match | null): readonly Entry[] => [
  ...(before === null ? [] : [before]),
  ...(match?.replaces ?? []),
]

export interface Paid extends Pick<Asked, "match" | "paysBill"> {
  /** Null shows the figures without it. */
  entry: Entry | null
  before: Entry | null
}

/**
 * The figures once an entry is stored, with what it pays: an assumed payment gives way to it, and
 * the date of an item is settled.
 */
export function withPaid(
  known: MoneySnapshot,
  { entry, before, match, paysBill }: Paid,
): MoneySnapshot {
  const gone = replacedBy(before, match)
  if (entry === null) return gone.reduce((all, one) => withEntry(all, { before: one }), known)
  const { today } = known
  const card = known.cards.find(({ accountId }) => accountId === entry.toAccountId)
  const facts = card && gone.reduce((all, one) => withChange(all, { before: one }, today), card)
  const answer = facts && billAnswered(facts, { before: gone, after: entry }, paysBill, today)
  const { notForBill, reopens } =
    typeof answer === "object" ? answer : { notForBill: false, reopens: null }
  const after = { ...entry, notForBill }
  const { snapshot } = beforeGiven(
    known,
    { before, after, pays: match && { itemId: match.id, date: match.due } },
    { now: knownFrom(known).now, idFor: (key) => key },
  )
  const cards = snapshot.cards.map((facts) =>
    reopens !== null && facts.accountId === entry.toAccountId ? reopened(facts, reopens) : facts,
  )
  invariant(match === null || entry.itemId === null, "an entry that pays two things")
  const open = (match?.replaces ?? []).reduce<MoneySnapshot>(
    (all, one) => withEntry(all, { before: one }),
    {
      ...snapshot,
      cards,
    },
  )
  return withEntry(open, {
    ...(before && { before }),
    after: { ...after, ...(match && { itemId: match.id }) },
    ...(match && { due: match.due }),
  })
}
