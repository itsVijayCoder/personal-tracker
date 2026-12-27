import type { MoneyLists } from "@/modules/money/domain"
import type { MoneySnapshot } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { type Draft, newDraft } from "./draft"
import { openOn } from "./match-items"

/** A bill of a card that is out and not paid in full. */
export interface BillToPay {
  cardId: string
  name: string
  paidFromId: string
  statementDate: DateKey
  dueDate: DateKey
  left: Paise
  /** An older bill of the same card. A payment lowers that one first. */
  after: DateKey | null
}

/** The bills of all cards that can be paid today, the one that is due first at the top. */
export const billsToPay = (snapshot: MoneySnapshot): readonly BillToPay[] =>
  snapshot.accounts
    .flatMap(({ account }) => {
      if (account.holder !== "me" || account.card === null) return []
      const { id: cardId, name, card } = account
      return openOn(snapshot, cardId).map(({ statementDate, dueDate, left }, index, all) => ({
        ...{ cardId, name, paidFromId: card.paidFromId, statementDate, dueDate, left },
        after: index === 0 ? null : (all[0]?.dueDate ?? null),
      }))
    })
    .toSorted((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0))

/** The Add screen as it opens to pay all that is left on a bill. */
export const draftToPay = (
  { cardId, paidFromId, statementDate }: BillToPay,
  { id, today, lists }: { id: string; today: DateKey; lists: MoneyLists },
): Draft => ({
  ...newDraft({ id, mode: "move", today }, lists),
  accountId: paidFromId,
  toAccountId: cardId,
  paysOff: { cardId, statementDate },
})
