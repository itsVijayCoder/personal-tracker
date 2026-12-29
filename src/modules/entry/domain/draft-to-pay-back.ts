import type { ListedPerson, MoneyLists } from "@/modules/money/domain"
import type { DateKey } from "@/shared/date"
import { blankDraft, type Draft } from "./draft"
import { keypadOf } from "./keypad"
import { usualBank } from "./usual-bank"

/** The Add screen as it opens to settle with a person, all that is open or a part of it. */
export function draftToPayBack(
  { id: personId, balance }: Pick<ListedPerson, "id" | "balance">,
  lists: MoneyLists,
  { id, today, how }: { id: string; today: DateKey; how: "all" | "part" },
): Draft {
  const bank = usualBank(lists)
  const isOwed = balance > 0
  return {
    ...blankDraft({ id, mode: "move", today, accountId: isOwed ? personId : bank }),
    accountChosen: true,
    toAccountId: isOwed ? bank : personId,
    ...(how === "all" && { keypad: keypadOf(Math.abs(balance)), filled: true }),
  }
}
