import { type ListedAccount, openBill } from "@/modules/money/domain"
import type { MoneySnapshot } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { billsOn } from "./bill-offers"
import { blankDraft, type Draft } from "./draft"
import { keypadOf } from "./keypad"

/** A bill of a card that is out and not paid in full. */
export interface BillToPay {
  cardId: string
  name: string
  paidFromId: string
  statementDate: DateKey
  dueDate: DateKey
  left: Paise
}

/** The open bill of each card that has one, the one that is due first at the top. */
export const billsToPay = (snapshot: MoneySnapshot): readonly BillToPay[] =>
  snapshot.accounts
    .flatMap(({ account }) => {
      if (account.holder !== "me" || account.card === null) return []
      const { id: cardId, name } = account
      const bill = openBill(billsOn(snapshot, cardId))
      if (bill === undefined) return []
      const { statementDate, dueDate, left, paidFromId } = bill
      return [{ cardId, name, paidFromId, statementDate, dueDate, left }]
    })
    .toSorted((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0))

interface CardToPay extends Pick<BillToPay, "cardId" | "paidFromId"> {
  /** Null for all that the card owes, when no bill is out. */
  statementDate: DateKey | null
}

/** The Add screen as it opens to pay all that is left on a bill. */
export const draftToPay = (
  { cardId, paidFromId, statementDate }: CardToPay,
  { id, today }: { id: string; today: DateKey },
): Draft => ({
  ...blankDraft({ id, mode: "move", today, accountId: paidFromId }),
  toAccountId: cardId,
  paysOff: { cardId, statementDate, opened: statementDate },
})

/** The same for a loan, with what is paid each month where somebody said it, or all where less is owed. */
export function draftToPayLoan(
  { id: loanId, payment, balance }: Pick<ListedAccount, "id" | "payment" | "balance">,
  usualId: string | null,
  { id, today }: { id: string; today: DateKey },
): Draft {
  const owed = 0 - balance
  return {
    ...blankDraft({ id, mode: "move", today, accountId: payment?.paidFromId ?? usualId }),
    accountChosen: true,
    toAccountId: loanId,
    ...(payment && { keypad: keypadOf(Math.min(payment.amount, owed)), filled: true }),
    ...(payment && owed <= payment.amount && { paysOff: { openId: loanId, note: "" } }),
  }
}

/** The same with a transfer between two accounts, filled in. */
export const draftToMove = (
  { fromId, toId, amount }: { fromId: string; toId: string; amount: Paise },
  { id, today }: { id: string; today: DateKey },
): Draft => ({
  ...blankDraft({ id, mode: "move", today, accountId: fromId }),
  ...{ accountChosen: true, toAccountId: toId, keypad: keypadOf(amount), filled: true },
})

/** The same to move money out of an account, wherever it goes. */
export const draftFrom = (
  accountId: string,
  { id, today }: { id: string; today: DateKey },
): Draft => ({ ...blankDraft({ id, mode: "move", today, accountId }), accountChosen: true })
