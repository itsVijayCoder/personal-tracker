import type { OwnAccount } from "./account"
import { behaviourOf } from "./behaviours"
import type { MoneyLists } from "./lists"

/** Whether it can be what is usually paid with: money to spend, or a card. */
export const mayBeUsual = ({
  behaviour,
  closed,
}: Pick<OwnAccount, "behaviour"> & { closed: boolean }): boolean => {
  const { addsInterest, mayCount, owes } = behaviourOf(behaviour)
  return !closed && !addsInterest && (mayCount || owes)
}

type Usual = Pick<MoneyLists, "payAccountId" | "incomeAccountId">

/**
 * The usual account stays as it was chosen while it can be that, and the one for income while it can
 * be spent from. Otherwise it is the first that can be spent from, and for income the first that is
 * not cash.
 */
export function usualIn(
  accounts: readonly (Pick<OwnAccount, "id" | "behaviour" | "cash"> & { closed: boolean })[],
  { payAccountId, incomeAccountId }: Usual,
): Usual {
  const toSpend = accounts.filter((one) => !one.closed && behaviourOf(one.behaviour).mayCount)
  const stays = (id: string | null, among: readonly { id: string }[]) =>
    among.some((one) => one.id === id)
  const firstBank = toSpend.find(({ cash }) => !cash)
  return {
    payAccountId: stays(payAccountId, accounts.filter(mayBeUsual))
      ? payAccountId
      : (toSpend[0]?.id ?? null),
    incomeAccountId: stays(incomeAccountId, toSpend) ? incomeAccountId : (firstBank?.id ?? null),
  }
}
