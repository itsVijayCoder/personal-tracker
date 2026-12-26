import { changeAhead, isLoanPayment, nextOpen, type StoredItem } from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import { addMonths, type DateKey } from "@/shared/date"
import { newId } from "@/shared/id"
import type { Paise } from "@/shared/money"
import { nextOn } from "../domain"
import type { MoneyRows, StoredLists } from "./ports"
import { newRow } from "./rows"

type ItemChange = Change<Pick<MoneyRows, "items">>

/** What a loan costs each month. It is stored as an item, so that the horizon knows it too. */
export interface Terms {
  name: string
  amount: Paise
  day: number
  paidFromId: string
}

/** The payments of a loan, the one that holds now or held last first. */
export const paymentsOf = ({ items }: Pick<StoredLists, "items">, loanId: string) =>
  items.filter((item) => isLoanPayment(item) && item.toAccountId === loanId)

const termsOf = ({ name, amount, day, paidFromId }: Terms) =>
  ({
    name,
    amount,
    accountId: paidFromId,
    rule: { repeats: "month", every: 1, day },
  }) satisfies Partial<StoredItem>

/** The first payment is on its next day after today. */
export function startPayment(
  loanId: string,
  terms: Terms,
  today: DateKey,
  seriesId = loanId,
): ItemChange {
  const row: StoredItem = {
    ...newRow(),
    seriesId,
    entryKind: "move",
    label: "loan",
    toAccountId: loanId,
    categoryId: null,
    startsOn: nextOn(terms.day, today),
    endsOn: null,
    isMainIncome: false,
    trialEnds: null,
    tracksUse: false,
    cancelUrl: null,
    status: "active",
    clientId: null,
    ...termsOf(terms),
  }
  return { op: "insert", table: "items", row }
}

/** The first day of new terms: in the month of the next payment, or a month later if it is over. */
function firstDay(next: DateKey, day: number, today: DateKey): DateKey {
  const sameMonth = addMonths(next, 0, day)
  return sameMonth > today ? sameMonth : addMonths(next, 1, day)
}

/** Changes a payment from its next day on, so that what was paid before keeps its figures. */
export function changePayment(item: StoredItem, terms: Terms, today: DateKey): ItemChange[] {
  const update = (after: StoredItem): ItemChange => ({
    op: "update",
    table: "items",
    before: item,
    after,
  })
  const { rule } = item
  const isSame =
    item.amount === terms.amount &&
    item.accountId === terms.paidFromId &&
    "day" in rule &&
    rule.day === terms.day
  if (isSame) return item.name === terms.name ? [] : [update({ ...item, name: terms.name })]

  // Of a closed loan. It starts again with these terms if the loan comes back.
  if (item.status === "ended") return [update({ ...item, ...termsOf(terms) })]

  const next = nextOpen({ item, settlements: [] }, today)
  if (next === null) return [startPayment(item.toAccountId ?? "", terms, today, item.seriesId)]
  // One that has never happened has no past to keep.
  if (item.startsOn > today) {
    return [update({ ...item, ...termsOf(terms), startsOn: nextOn(terms.day, today) })]
  }

  const startsOn = firstDay(next, terms.day, today)
  const change = { ...newRow(), ...termsOf(terms), startsOn }
  const { ended, started } = changeAhead(item, next, newId(), change)
  return [update(ended), { op: "insert", table: "items", row: started }]
}
