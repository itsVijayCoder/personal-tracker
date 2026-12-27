import {
  billOfDay,
  billsAsked,
  type CardBill,
  cardBills,
  type CardFacts,
  type Entry,
  keepsAnswer,
} from "@/modules/money/domain"
import { type MoneySnapshot, withEntry } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Draft } from "./draft"
import { isAlike } from "./match-items"

/** "This pays the bill of the card", with what stands as its answer. Null while it needs one. */
export interface BillOffer {
  cardId: string
  /** Of the card. */
  name: string
  bill: CardBill
  /** What it takes without this entry. */
  amount: Paise
  isAlike: boolean
  answer: "yes" | "no" | null
}

/** What a bill takes today. A payment that the app took for made is still to be paid. */
export const toPay = ({ taken, left }: Pick<CardBill, "taken" | "left">): Paise => taken + left

export const billKey = (cardId: string, statementDate: DateKey) => `${cardId} ${statementDate}`

interface Typed {
  entry: Entry
  /** The entries whose place it takes: itself before it was changed, or a guess for an item. */
  before: readonly Entry[]
}

/** The facts of the card that a transfer goes to, as if it were not there yet. */
function factsFor({ entry, before }: Typed, snapshot: MoneySnapshot): CardFacts | undefined {
  if (entry.kind !== "move") return undefined
  const without = before.reduce((all, one) => withEntry(all, { before: one }), snapshot)
  return without.cards.find(({ accountId }) => accountId === entry.toAccountId)
}

/**
 * The bills of a card that a transfer may pay, one after the other: the next one is asked about once
 * the one before is said to be another. An open bill is what a transfer to the card pays unless
 * somebody says no. One that the app took as paid needs an answer.
 */
export function billOffersFor(
  draft: Pick<Draft, "bills" | "repeat" | "paysOff">,
  typed: Typed,
  snapshot: MoneySnapshot,
): readonly BillOffer[] {
  const { entry, before } = typed
  const facts = factsFor(typed, snapshot)
  if (facts === undefined) return []
  const { accountId: cardId } = facts
  const name = snapshot.accounts.find(({ account }) => account.id === cardId)?.account.name ?? ""
  const kept = before.find((one) => keepsAnswer(facts, one, entry))
  const own = billOfDay(facts.bills, entry, facts)?.statementDate

  const offers: BillOffer[] = []
  for (const { bill, mustAnswer } of billsAsked(facts, entry, snapshot.today)) {
    const isOwn = bill.statementDate === own
    if (kept !== undefined && !isOwn) continue
    const amount = toPay(bill)
    const isClose = isAlike(entry.amount, amount)
    const said = draft.bills[billKey(cardId, bill.statementDate)]
    const isLikely = isOwn && isClose && draft.repeat === null && draft.paysOff === null
    const usual = kept === undefined ? !mustAnswer || isLikely || null : !kept.notForBill
    const is = said ?? usual
    const answer = is === null ? null : is ? "yes" : "no"
    offers.push({ cardId, name, bill, amount, isAlike: isClose, answer })
    if (answer !== "no") break
  }
  return offers
}

/**
 * What the answers say of a transfer: the bill that it pays, by its statement day, or null for none.
 * Undefined when nobody was asked, or has not answered.
 */
export function billPaid(
  offers: readonly BillOffer[],
  { entry }: Typed,
  snapshot: MoneySnapshot,
): DateKey | null | undefined {
  if (offers.length === 0 || offers.some(({ answer }) => answer === null)) return undefined
  const chosen = offers.find(({ answer }) => answer === "yes")
  if (chosen !== undefined) return chosen.bill.statementDate
  const facts = snapshot.cards.find(({ accountId }) => accountId === entry.toAccountId)
  const own = facts && billOfDay(facts.bills, entry, facts)?.statementDate
  // It is not the older one, and the newer one has nothing to ask about.
  const isAsked = offers.some(({ bill }) => bill.statementDate === own)
  return isAsked ? null : own
}

/** The bills of one card as they stand. */
export function billsOn({ cards, today }: MoneySnapshot, cardId: string): readonly CardBill[] {
  const facts = cards.find(({ accountId }) => accountId === cardId)
  return facts === undefined ? [] : cardBills(facts, today)
}
