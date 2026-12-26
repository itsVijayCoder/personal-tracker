import type { OwnAccount } from "./account"
import { behaviourOf } from "./behaviours"
import type { MoneyLists } from "./lists"

type Usual = Pick<MoneyLists, "payAccountId" | "incomeAccountId">

/**
 * The usual account and the one for income stay as they were chosen while they can be spent from.
 * Otherwise it is the first that can be, and for income the first that is not cash.
 */
export function usualIn(
  accounts: readonly (Pick<OwnAccount, "id" | "behaviour" | "cash"> & { closed: boolean })[],
  { payAccountId, incomeAccountId }: Usual,
): Usual {
  const toSpend = accounts.filter((one) => !one.closed && behaviourOf(one.behaviour).mayCount)
  const keepOr = (chosen: string | null, first: { id: string } | undefined) =>
    toSpend.some(({ id }) => id === chosen) ? chosen : (first?.id ?? null)
  return {
    payAccountId: keepOr(payAccountId, toSpend[0]),
    incomeAccountId: keepOr(
      incomeAccountId,
      toSpend.find(({ cash }) => !cash),
    ),
  }
}
