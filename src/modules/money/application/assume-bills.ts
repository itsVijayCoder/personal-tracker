import { assumedPayments } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import type { UseCase } from "@/shared/use-case"
import { countsAfter, type StoredEntry } from "../domain"
import { besideAssumed, cardsAfter, entryChange } from "./after"
import { billChanges } from "./bill-changes"
import { billTaken } from "./doubts"
import { factsOf } from "./facts"
import { entryOf } from "./listed"
import type { MoneyPorts, StoredLists } from "./ports"
import { newEntry } from "./rows"
import { entryOfItem } from "./settle"
import { settlementChange } from "./settlements"

/** So many at a time stay within the statements of one request. The next run takes the others. */
const atOnce = 15

/**
 * What is left on each card's oldest bill, when that was due before today. Every payment lowers the
 * oldest one first, so while somebody says that one is not paid, those after it wait too. And when
 * the card was checked since, it said that this is still owed.
 */
const paymentsOfCards = (stored: StoredLists, today: DateKey, now: number): StoredEntry[] =>
  cardsAfter(stored, [], today).flatMap(({ account, check, bills }) => {
    const bill = bills.find(({ left }) => left > 0)
    if (bill === undefined || bill.reopened || bill.dueDate >= today) return []
    const payment = newEntry({
      ...{ kind: "move", accountId: account.card.paidFromId, toAccountId: account.id },
      ...{ amount: bill.left, date: bill.dueDate, enteredAt: now, note: "", categoryId: null },
      ...{ itemId: null, assumed: true },
    })
    if (!countsAfter(check, entryOf(payment))) return []
    const paying = bill.statementDate
    return [besideAssumed(stored, { before: null, after: payment }, today, { paying })]
  })

/**
 * Takes the bills as paid whose day has passed, each on the day it was due, and those of cards once
 * nothing else is left to take. Income waits for a person, and so does what somebody said is not
 * paid yet. A transfer to a card whose bill is taken as paid may be for that bill. So its date is
 * opened for a person as well, and it stays open once nobody looks at that bill any more.
 */
export const makeAssumeBills =
  ({ money, commit }: MoneyPorts): UseCase<unknown, { settled: number }> =>
  async (_input, context) => {
    const { today, now } = context
    const stored = await money.lists(today)
    const facts = factsOf(stored, today)
    const dates = assumedPayments(facts)
      .slice(0, atOnce)
      .map(({ item, due: date, amount }) => {
        const made = entryOfItem(item, { amount, date, assumed: true, now })
        const payment = besideAssumed(stored, { before: null, after: made }, today)
        const isDoubtful = billTaken({ before: null, after: payment }, facts) !== null
        const own = stored.items.find(({ id }) => id === item.id)
        invariant(own !== undefined, "a payment of an item that is not there")
        const settled = isDoubtful
          ? ({ date, result: "reopened", transactionId: null } as const)
          : ({ date, result: "paid", transactionId: payment.id } as const)
        const settlement = settlementChange(stored, own, null, settled, context)
        return { payments: isDoubtful ? [] : [payment], settlement }
      })
    const payments =
      dates.length > 0
        ? dates.flatMap(({ payments }) => payments)
        : paymentsOfCards(stored, today, now).slice(0, atOnce)
    const steps = payments.map((after) => ({ before: null, after }))
    const changes = [
      ...steps.map(entryChange),
      ...dates.map(({ settlement }) => settlement),
      ...billChanges(stored, { steps, paidBills: [] }, today),
    ]
    await commit.commit(changes, { label: "Bills", undo: false }, context)
    return { settled: Math.max(dates.length, payments.length) }
  }
