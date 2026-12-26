import { accountStates, type MoneyReader } from "@/modules/money/application"
import type { UseCase } from "@/shared/use-case"
import { type MoneySnapshot, startSettings } from "../domain"

/** Everything that the figures rest on. Bills and salaries have no screen yet, so there are none. */
export const makeGetMoneySnapshot =
  (ports: { money: Pick<MoneyReader, "lists"> }): UseCase<unknown, MoneySnapshot> =>
  async (_input, { today }) => ({
    today,
    accounts: accountStates(await ports.money.lists(today), today),
    items: [],
    bills: [],
    settings: startSettings,
    everydayToday: {},
    mainIncome: null,
  })
