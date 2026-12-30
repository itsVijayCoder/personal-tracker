import type { ListedAccount, MoneyLists } from "@/modules/money/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { draftToMove } from "./bills-to-pay"
import type { Draft } from "./draft"
import { usualBank } from "./usual-bank"

/** Cash that shows less than nothing, as money went into it that nobody wrote down. */
export interface CashToExplain {
  account: ListedAccount
  missing: Paise
}

/** Only cash. A bank account can really be below zero. */
export const cashToExplain = ({ accounts }: Pick<MoneyLists, "accounts">): CashToExplain[] =>
  accounts
    .filter(({ cash, closed, balance }) => cash && !closed && balance < 0)
    .map((account) => ({ account, missing: -account.balance }))

/** The Add screen as it opens for the withdrawal that is missing, from the usual account. */
export const draftOfCashOut = (
  { account, missing }: CashToExplain,
  lists: MoneyLists,
  start: { id: string; today: DateKey },
): Draft => draftToMove({ fromId: usualBank(lists), toId: account.id, amount: missing }, start)
