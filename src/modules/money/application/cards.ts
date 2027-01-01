import { addDays, type DateKey, startOf } from "@/shared/date"
import type {
  BillInput,
  CardFacts,
  Entry,
  StoredAccount,
  StoredEntry,
  StoredStatement,
} from "../domain"
import { cardBills, cardFacts, followBills } from "../domain"
import { entryChange, type EntryStep, storedAfter } from "./after"
import type { StoredLists } from "./ports"
import { newRow } from "./rows"

/** What the bills of every card are worked out from, closed ones too. */
export function cardsIn(stored: StoredLists, today: DateKey): readonly CardFacts[] {
  const byCard = new Map<string, Entry[]>()
  for (const { id, statementDay } of stored.accounts) if (statementDay !== null) byCard.set(id, [])
  if (byCard.size === 0) return []
  for (const row of stored.cardEntries) {
    const entry = row
    byCard.get(row.accountId)?.push(entry)
    if (row.toAccountId !== null) byCard.get(row.toAccountId)?.push(entry)
  }
  const overAt = (day: DateKey) => startOf(addDays(day, 1), stored.settings.timeZone)
  return stored.accounts.flatMap(({ id, statementDay, dueDay, paidFromId }) => {
    if (statementDay === null || dueDay === null || paidFromId === null) return []
    const own = ({ accountId }: { accountId: string }) => accountId === id
    const record = {
      account: { id, card: { statementDay, dueDay, paidFromId } },
      statements: stored.statements.filter(own),
      checks: stored.cardChecks.filter(own),
      entries: byCard.get(id) ?? [],
    }
    return [cardFacts(record, today, overAt)]
  })
}

/**
 * The bills that still wait to leave from some accounts that do not pay their cards any more. Who pays
 * a card is asked of the card.
 */
export function billsWaitingFor(
  stored: StoredLists,
  isPayer: (accountId: string) => boolean,
  today: DateKey,
): { card: StoredAccount; paidFromId: string }[] {
  const cards = stored.accounts.filter(({ id, paidFromId: now }) =>
    stored.statements.some(
      ({ accountId, paidFromId }) =>
        accountId === id && paidFromId !== null && paidFromId !== now && isPayer(paidFromId),
    ),
  )
  if (cards.length === 0) return []
  return cardsIn({ ...stored, accounts: cards }, today).flatMap((facts) => {
    const card = cards.find(({ id }) => id === facts.accountId)
    return cardBills(facts, today).flatMap(({ left, paidFromId }) =>
      card && left > 0 && paidFromId !== card.paidFromId && isPayer(paidFromId)
        ? [{ card, paidFromId }]
        : [],
    )
  })
}

/** What brings the assumed payments of all cards to what the facts say. */
export function guessSteps(
  stored: StoredLists,
  today: DateKey,
  cards: readonly CardFacts[] = cardsIn(stored, today),
): readonly EntryStep[] {
  const assumed = stored.cardEntries.filter((entry) => entry.assumed)
  const guesses = assumed
  const rowOf = (entry: Entry | undefined) => assumed.find(({ id }) => id === entry?.id) ?? null
  return cards
    .flatMap((facts) => followBills(facts, guesses, today))
    .map(({ before, after }) => {
      const row = rowOf(before)
      return { before: row, after: after === undefined ? null : asRow(after, row) }
    })
}

/** An entry that the rules of money made, as it is stored. */
export const asRow = (entry: Entry, row: StoredEntry | null): StoredEntry => ({
  ...(row ?? { ...newRow(entry.id), clientId: null, personSince: null }),
  ...entry,
})

/**
 * What is stored, with the assumed payments that the next save or the next run of the job will
 * store, and these payments alone. Every bill is worked out for it, so ask once.
 */
export function withGuesses(
  stored: StoredLists,
  today: DateKey,
): { stored: StoredLists; steps: readonly EntryStep[] } {
  const steps = guessSteps(stored, today)
  return { stored: storedAfter(stored, steps.map(entryChange), today), steps }
}

/** Everything that is worked out for somebody rests on this. */
export const upToDate = (stored: StoredLists, today: DateKey): StoredLists =>
  withGuesses(stored, today).stored

/** What is stored of a bill, or a new row when nothing is. */
export function rowOfBill(
  stored: StoredLists,
  { cardId, statementDate }: BillInput,
  today: DateKey,
): StoredStatement | undefined {
  const row = stored.statements.find(
    (one) => one.accountId === cardId && one.statementDate === statementDate,
  )
  if (row !== undefined) return row
  const facts = cardsIn(stored, today).find(({ accountId }) => accountId === cardId)
  const bill = facts?.bills.find((one) => one.statementDate === statementDate)
  if (facts === undefined || bill === undefined) return undefined
  const { dueDate, reopened } = bill
  const known = cardBills(facts, today).find((one) => one.statementDate === statementDate)
  return {
    ...newRow(),
    ...{ accountId: cardId, statementDate, dueDate, endsOn: null, paidFromId: null },
    ...{ amount: known?.amount ?? 0, confirmed: false, reopened, transactionId: null },
  }
}
