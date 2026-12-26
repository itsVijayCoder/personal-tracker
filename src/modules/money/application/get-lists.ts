import type { UseCase } from "@/shared/use-case"
import { addDays } from "@/shared/date"
import { type MoneyLists, type OftenBought, oftenDays, oftenIn } from "../domain"
import { toLists } from "./listed"
import type { MoneyReader } from "./ports"

export const makeGetLists =
  (ports: { money: Pick<MoneyReader, "lists"> }): UseCase<unknown, MoneyLists> =>
  async (_input, { today }) =>
    toLists(await ports.money.lists(today), today)

/** What was bought most often lately, to be bought again with one tap. */
export const makeGetOftenBought =
  (ports: {
    money: Pick<MoneyReader, "boughtSince">
  }): UseCase<unknown, { bought: readonly OftenBought[] }> =>
  async (_input, { today }) => ({
    bought: oftenIn(await ports.money.boughtSince(addDays(today, -oftenDays), today)),
  })
