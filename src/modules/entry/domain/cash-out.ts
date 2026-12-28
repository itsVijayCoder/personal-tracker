import { isToSpend, type ListedAccount, type MoneyLists } from "@/modules/money/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { blankDraft, type Draft } from "./draft"
import { keypadOf } from "./keypad"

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
export function draftOfCashOut(
  { account, missing }: CashToExplain,
  { accounts, payAccountId, incomeAccountId }: MoneyLists,
  { id, today }: { id: string; today: DateKey },
): Draft {
  const banks = accounts.filter((one) => !one.closed && !one.cash && isToSpend(one))
  const from =
    banks.find((one) => one.id === payAccountId) ??
    banks.find((one) => one.id === incomeAccountId) ??
    banks[0]
  return {
    ...blankDraft({ id, mode: "move", today, accountId: from?.id ?? null }),
    accountChosen: from !== undefined,
    toAccountId: account.id,
    keypad: keypadOf(missing),
    filled: true,
  }
}
