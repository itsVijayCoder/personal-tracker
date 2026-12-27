import type { Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import { type BillDays, billOfDay, type StoredEntry } from "../domain"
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
import type { MoneyReader, MoneyRows, PaidBill, StoredLists, ToCard } from "./ports"
import { entryOf } from "./rows"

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
 * What the app assumed for bills before the last two, where some changes leave a real payment in
 * their time: Undo gives it back, or the statement of its day is another one. Those bills are not
 * worked out any more, so nothing else would take it away.
 */
export async function replacedBy(
  money: Pick<OldBillReader, "listsAndEntry" | "billPaidBy">,
  stored: StoredLists,
  own: Changes,
  today: DateKey,
): Promise<Changes> {
  const cards = cardsIn(storedAfter(stored, own, today), today)
  const isWorkedOut = (cardId: string, { statementDate }: Pick<BillDays, "statementDate">) =>
    cards.some(
      ({ accountId, bills }) =>
        accountId === cardId && bills.some((bill) => bill.statementDate === statementDate),
    )
  const places = new Map<string, NonNullable<ToCard>>()
  const look = (place: NonNullable<ToCard>) =>
    places.set(`${place.toAccountId ?? ""} ${place.date}`, place)

  for (const { after } of entrySteps(own)) {
    const facts = cards.find(({ accountId }) => accountId === after?.toAccountId)
    if (after?.kind !== "move" || facts === undefined || after.notForBill) continue
    if (billOfDay(facts.bills, entryOf(after), facts) !== undefined) continue
    if (after.assumed && after.itemId === null) {
      const bill = await money.billPaidBy(after)
      if (bill === null || !isPaidAfter(bill, own, after.id)) continue
      throw new AppError(
        "rule",
        "A payment of this bill was recorded since, so it cannot be undone.",
      )
    }
    look(after)
  }
  // On which side of a statement a payment of its day is, depends on when that was confirmed.
  for (const { before, after } of checkSteps(own)) {
    const check = after ?? before
    const facts = cards.find(({ accountId }) => accountId === check?.accountId)
    if (check?.ofStatement !== true || facts === undefined) continue
    if (facts.bills.some(({ statementDate }) => statementDate < check.date)) continue
    look({ toAccountId: check.accountId, date: check.date })
  }

  const known = new Set(entrySteps(own).flatMap(({ before, after }) => (after ?? before)?.id ?? []))
  const replaced = new Map<string, StoredEntry>()
  for (const place of places.values()) {
    const { oldBills } = await money.listsAndEntry(today, "", place)
    for (const { statement, payment } of oldBills) {
      if (isWorkedOut(statement.accountId, statement) || known.has(payment.id)) continue
      const bill = await money.billPaidBy(payment)
      if (bill !== null && isPaidAfter(bill, own, payment.id)) replaced.set(payment.id, payment)
    }
  }
  return [...replaced.values()].map((before) => entryChange({ before, after: null }))
}
