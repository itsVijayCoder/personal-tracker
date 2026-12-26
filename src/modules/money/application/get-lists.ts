import type { UseCase } from "@/shared/use-case"
import type { MoneyLists } from "../domain"
import { toLists } from "./listed"
import type { MoneyReader } from "./ports"

export const makeGetLists =
  (ports: { money: Pick<MoneyReader, "lists"> }): UseCase<unknown, MoneyLists> =>
  async (_input, { today }) =>
    toLists(await ports.money.lists(today), today)
