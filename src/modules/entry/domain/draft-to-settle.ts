import type { Item } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import { blankDraft, type Draft } from "./draft"
import { keypadOf } from "./keypad"

/** The Add screen as it opens to say that a date of an item has happened, as it was expected. */
export const draftToSettle = (
  { id: itemId, entryKind: mode, name: note, ...item }: Item,
  { id, due, date }: { id: string; due: DateKey; date: DateKey },
): Draft => ({
  ...blankDraft({ id, mode, today: date, accountId: item.accountId }),
  toAccountId: item.toAccountId,
  accountChosen: true,
  keypad: keypadOf(item.amount),
  filled: true,
  note,
  categoryId: item.categoryId,
  openedFor: { itemId, due, note },
})
