import { isLoanPayment, type Item } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { blankDraft, type Draft } from "./draft"
import { keypadOf } from "./keypad"

/** The Add screen as it opens to say that a date of an item has happened, as it was expected. */
export const draftToSettle = (
  { id: itemId, entryKind: mode, name: note, ...item }: Item,
  { id, due, date, amount }: { id: string; due: DateKey; date: DateKey; amount: Paise },
): Draft => ({
  ...blankDraft({ id, mode, today: date, accountId: item.accountId }),
  toAccountId: item.toAccountId,
  goalId: item.goalId,
  accountChosen: true,
  keypad: keypadOf(amount),
  filled: true,
  note,
  // A payment of a loan that is not the one of this date is still one that nobody typed.
  ...(isLoanPayment(item) &&
    item.toAccountId !== null && { paysOff: { openId: item.toAccountId, note } }),
  categoryId: item.categoryId,
  openedFor: {
    ...{ itemId, due, note, kind: mode, fills: true },
    ...{ accountId: item.accountId, toAccountId: item.toAccountId },
  },
})
