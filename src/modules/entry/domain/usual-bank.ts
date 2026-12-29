import { isToSpend, type MoneyLists } from "@/modules/money/domain"

/** The account that money is moved from when nobody says another: the usual one that is no cash. */
export function usualBank({ accounts, payAccountId, incomeAccountId }: MoneyLists): string | null {
  const banks = accounts.filter((one) => !one.closed && !one.cash && isToSpend(one))
  const from =
    banks.find((one) => one.id === payAccountId) ??
    banks.find((one) => one.id === incomeAccountId) ??
    banks[0]
  return from?.id ?? null
}
