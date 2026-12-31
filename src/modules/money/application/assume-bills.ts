import { type StoredItem, timePassed } from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import { newId } from "@/shared/id"
import { invariant } from "@/shared/invariant"
import type { Context, UseCase } from "@/shared/use-case"
import { entryChange, storedAfter } from "./after"
import { asRow } from "./cards"
import { reopenLeftOver } from "./close-account"
import { factsOf } from "./facts"

import { endPlan, plansOver } from "./plans"
import type { MoneyPorts, MoneyRows, StoredLists } from "./ports"
import { settlementChange } from "./settlements"
import { asItIsStored, followersOf, type Stage } from "./store"

/** So many at a time stay within the statements of one request. The next run takes the others. */
const atOnce = 15

/** Opens the closed accounts that are no longer at zero, unless a person has to do something first. */
function openAgain(...given: Parameters<typeof reopenLeftOver>): Change<MoneyRows>[] {
  try {
    return reopenLeftOver(...given).changes
  } catch (error) {
    if (error instanceof AppError) return []
    throw error
  }
}

/** What the job stores, as time has passed since it ran last. */
function jobOn(stored: StoredLists, context: Context): Stage & { settled: number } {
  const { today, now } = context
  const due = timePassed(factsOf(stored, today), now, atOnce).passed.map(
    ({ itemId, due: date, entry, waits }) => ({
      ...{ itemId, date },
      payment: waits ? null : asRow({ ...entry, id: newId() }, null),
    }),
  )
  const rowOf = (id: string): StoredItem => {
    const row = stored.items.find((one) => one.id === id)
    invariant(row !== undefined, "a payment of an item that is not there")
    return row
  }
  // One table after the other, as each change of table is a statement of its own.
  const paid = [
    ...due.flatMap(({ payment }) =>
      payment === null ? [] : [entryChange({ before: null, after: payment })],
    ),
    ...due.map(({ itemId, date, payment }) => {
      const settled =
        payment === null
          ? ({ date, result: "reopened", transactionId: null } as const)
          : ({ date, result: "paid", transactionId: payment.id } as const)
      return settlementChange(stored, rowOf(itemId), null, settled, context)
    }),
  ]
  // What is paid now can open something again that is to be paid back.
  const over = plansOver(storedAfter(stored, paid, today), context).slice(0, atOnce - due.length)
  const changes = asItIsStored(stored, [...paid, ...over.map(endPlan)], context)
  const { after, following, guesses, balances } = followersOf(stored, changes, today)
  const own = [...changes, ...openAgain(after, { changes, balances }, today)]
  return { own, following, settled: due.length + over.length + guesses.length }
}

/**
 * Takes the bills as paid whose day has passed, each on the day it was due, and brings what is
 * assumed for the bills of cards to what the facts say. Income waits for a person, and so does what
 * somebody said is not paid yet. A transfer to a card whose bill is taken as paid may be for that
 * bill. So its date is opened for a person as well. When the goals then hold more than there is, Plan
 * asks which one it came from. It pays nobody back, and only puts away what was paid back long ago.
 */
export const makeAssumeBills =
  ({ money, commit }: MoneyPorts): UseCase<unknown, { settled: number }> =>
  async (_input, context) => {
    const { own, following, settled } = jobOn(await money.lists(context.today), context)
    await commit.commit([...own, ...following], { label: "Bills", undo: false }, context)
    return { settled }
  }
