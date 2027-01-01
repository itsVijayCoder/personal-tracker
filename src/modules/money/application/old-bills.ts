import type { Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import type { StoredEntry } from "../domain"
import {
  checkSteps,
  entryChange,
  entrySteps,
  rowsAfter,
  statementSteps,
  storedAfter,
} from "./after"
import { isInTimeOf } from "./answers"
import { cardsIn } from "./cards"
import type { MoneyReader, MoneyRows, PaidBill, StoredLists } from "./ports"

type Changes = readonly Change<MoneyRows>[]
export type OldBillReader = Pick<MoneyReader, "lists" | "listsAndEntry" | "billPaidBy">

/** Whether anything but an assumed payment pays a bill once some changes are stored. */
function isPaidAfter({ statement, checks, transfers }: PaidBill, own: Changes, guessId: string) {
  const [after = statement] = rowsAfter([statement], statementSteps(own)).filter(
    ({ id }) => id === statement.id,
  )
  const isIn = isInTimeOf(after, rowsAfter(checks, checkSteps(own)))
  return rowsAfter(transfers, entrySteps(own)).some(
    (row) => row.kind === "move" && row.id !== guessId && !row.notForBill && isIn(row),
  )
}

/**
 * What the app assumed for bills before the last two, where the statement of its day is another one
 * and leaves a real payment in their time. Those bills are not worked out any more, so nothing else
 * would take it away.
 */
export async function replacedBy(
  money: Pick<OldBillReader, "listsAndEntry" | "billPaidBy">,
  stored: StoredLists,
  own: Changes,
  today: DateKey,
): Promise<Changes> {
  const cards = cardsIn(storedAfter(stored, own, today), today)
  const replaced = new Map<string, StoredEntry>()
  // On which side of a statement a payment of its day is, depends on when that was confirmed.
  for (const { after: check } of checkSteps(own)) {
    const facts = cards.find(({ accountId }) => accountId === check?.accountId)
    if (check === null || facts === undefined) continue
    if (facts.bills.some(({ statementDate }) => statementDate < check.date)) continue
    const place = { toAccountId: check.accountId, date: check.date }
    const { oldBills } = await money.listsAndEntry(today, "", place)
    for (const { statement, payment } of oldBills) {
      if (facts.bills.some(({ statementDate }) => statementDate === statement.statementDate)) {
        continue
      }
      const bill = await money.billPaidBy(payment)
      if (bill !== null && isPaidAfter(bill, own, payment.id)) replaced.set(payment.id, payment)
    }
  }
  return [...replaced.values()].map((before) => entryChange({ before, after: null }))
}
