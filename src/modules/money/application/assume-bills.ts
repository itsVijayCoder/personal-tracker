import {
  assumedPayments,
  overBy,
  paidOff,
  type StoredItem,
  withTimePassed,
} from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import { invariant } from "@/shared/invariant"
import type { UseCase } from "@/shared/use-case"
import { type CardFacts, isDoubtful, type StoredEntry, withChange } from "../domain"
import { entryChange } from "./after"
import { cardsIn } from "./cards"
import { reopenLeftOver } from "./close-account"
import { factsOf } from "./facts"
import { goalsKept } from "./goals"
import type { MoneyPorts, MoneyRows } from "./ports"
import { entryOfItem } from "./settle"
import { settlementChange } from "./settlements"
import { asGoalsGo, followersOf } from "./store"

/** So many at a time stay within the statements of one request. The next run takes the others. */
const atOnce = 15

/** Leaves out what would be a second payment of a card bill, one after the other. */
function withoutDoubtful(
  payments: readonly StoredEntry[],
  cards: readonly CardFacts[],
  today: DateKey,
): readonly StoredEntry[] {
  let known = cards
  return payments.filter((payment) => {
    if (known.some((facts) => isDoubtful(facts, payment, today))) return false
    known = known.map((facts) => withChange(facts, { after: payment }, today))
    return true
  })
}

/** Opens the closed accounts that are no longer at zero, unless a person has to do something first. */
function openAgain(...given: Parameters<typeof reopenLeftOver>): Change<MoneyRows>[] {
  try {
    return reopenLeftOver(...given).changes
  } catch (error) {
    if (error instanceof AppError) return []
    throw error
  }
}

/**
 * Takes the bills as paid whose day has passed, each on the day it was due, and brings what is
 * assumed for the bills of cards to what the facts say. Income waits for a person, and so does what
 * somebody said is not paid yet. A transfer to a card whose bill is taken as paid may be for that
 * bill. So its date is opened for a person as well. A goal that more is taken out of than it holds
 * then holds nothing.
 */
export const makeAssumeBills =
  ({ money, commit }: MoneyPorts): UseCase<unknown, { settled: number }> =>
  async (_input, context) => {
    const { today, now } = context
    const stored = await money.lists(today)
    const facts = factsOf(stored, today)
    const due = assumedPayments(facts)
      .slice(0, atOnce)
      .map(({ item, due: date, amount }) => ({
        ...{ item, date },
        payment: entryOfItem(item, { amount, date, assumed: true, now }),
      }))
    // A day that passed with nothing left to pay back is over, or it would pay the next debt.
    const over = paidOff(withTimePassed(facts, now, atOnce))
      .flatMap(({ item, plan, waiting }) => waiting.map((date) => ({ item, plan, date })))
      .filter(({ date }) => date < today)
      .slice(0, atOnce - due.length)
    const all = due.map(({ payment }) => payment)
    const payments = withoutDoubtful(all, cardsIn(stored, today), today)
    const rowOf = (id: string): StoredItem => {
      const row = stored.items.find((one) => one.id === id)
      invariant(row !== undefined, "a payment of an item that is not there")
      return row
    }
    // One table after the other, as each change of table is a statement of its own.
    const changes = asGoalsGo(stored, [
      ...payments.map((after) => entryChange({ before: null, after })),
      ...due.map(({ item, date, payment }) => {
        const settled = payments.includes(payment)
          ? ({ date, result: "paid", transactionId: payment.id } as const)
          : ({ date, result: "reopened", transactionId: null } as const)
        return settlementChange(stored, rowOf(item.id), null, settled, context)
      }),
      ...over.map(({ item, plan, date }) => {
        const [before = null] = stored.settlements.filter(
          (one) => one.itemId === item.id && one.date === date,
        )
        const settled = { date, ...overBy(plan ?? {}, stored.settlements) }
        return settlementChange(stored, rowOf(item.id), before, settled, context)
      }),
    ])
    const { after, whole, following, guesses, balances } = followersOf(stored, changes, today)
    const opened = openAgain(after, { changes, balances }, today)
    // Nobody is there to say which goal it came from. Plan asks for as long as it is not said.
    const kept = goalsKept(stored, { changes, after: whole }, { today })
    const label = { label: "Bills", undo: false }
    await commit.commit([...changes, ...following, ...opened, ...kept.changes], label, context)
    return { settled: due.length + over.length + guesses.length }
  }
