import { factsOf, type MoneyReader } from "@/modules/money/application"
import type { UseCase } from "@/shared/use-case"
import type { MoneySnapshot } from "../domain"

/** Everything that the figures rest on. */
export const makeGetMoneySnapshot =
  (ports: { money: Pick<MoneyReader, "lists"> }): UseCase<unknown, MoneySnapshot> =>
  async (_input, { today }) =>
    factsOf(await ports.money.lists(today), today)
