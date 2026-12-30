import { type StoredItem, timePassed } from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import { newId } from "@/shared/id"
import { invariant } from "@/shared/invariant"
import type { UseCase } from "@/shared/use-case"
import { entryChange, storedAfter } from "./after"
import { asRow } from "./cards"
import { reopenLeftOver } from "./close-account"
import { factsOf } from "./facts"
import { goalsKept } from "./goals"
import { endPlan, plansOver } from "./plans"
import type { MoneyPorts, MoneyRows } from "./ports"
import { settlementChange } from "./settlements"
import { asItIsStored, followersOf } from "./store"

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

/**
 * Takes the bills as paid whose day has passed, each on the day it was due, and brings what is
 * assumed for the bills of cards to what the facts say. Income waits for a person, and so does what
 * somebody said is not paid yet. A transfer to a card whose bill is taken as paid may be for that
 * bill. So its date is opened for a person as well. A goal that more is taken out of than it holds
 * then holds nothing. It pays nobody back, and only puts away what was paid back long ago.
 */
export const makeAssumeBills =
  ({ money, commit }: MoneyPorts): UseCase<unknown, { settled: number }> =>
  async (_input, context) => {
    const { today, now } = context
    const stored = await money.lists(today)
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
    const { after, whole, following, guesses, balances } = followersOf(stored, changes, today)
    const opened = openAgain(after, { changes, balances }, today)
    // Nobody is there to say which goal it came from. Plan asks for as long as it is not said.
    const kept = goalsKept(stored, { changes, after: whole }, { today })
    const label = { label: "Bills", undo: false }
    await commit.commit([...changes, ...following, ...opened, ...kept.changes], label, context)
    return { settled: due.length + over.length + guesses.length }
  }
