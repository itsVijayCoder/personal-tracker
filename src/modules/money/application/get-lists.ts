import type { UseCase } from "@/shared/use-case"
import { addDays } from "@/shared/date"
import {
  type EntriesInput,
  type EntriesPage,
  entriesAtOnce,
  type EntryFound,
  type MoneyLists,
  type OftenBought,
  oftenDays,
  oftenIn,
  placeText,
  searchFor,
} from "../domain"
import { toLists } from "./listed"
import type { MoneyReader } from "./ports"
import { seenEntryOf } from "./rows"

export const makeGetLists =
  (ports: { money: Pick<MoneyReader, "lists"> }): UseCase<unknown, MoneyLists> =>
  async (_input, { today }) =>
    toLists(await ports.money.lists(today), today)

/** One entry, for a screen that does not know what became of it. */
export const makeGetEntry =
  (ports: { money: Pick<MoneyReader, "entry"> }): UseCase<{ id: string }, EntryFound> =>
  async ({ id }) => {
    const found = await ports.money.entry(id)
    return found === null
      ? { entry: null, due: null }
      : { entry: seenEntryOf(found.row), due: found.due }
  }

/** A few entries of the list, and where to go on. */
export const makeGetEntries =
  (ports: { money: Pick<MoneyReader, "entriesFrom"> }): UseCase<EntriesInput, EntriesPage> =>
  async (
    { show, search, amounts, on = null, category = null, from = null, to = null, after = null },
    { today },
  ) => {
    const words = searchFor(search)
    // One more than wanted says whether there are more.
    const byAmount = amounts === "shown"
    const where = { show, on, category, days: from && to && { from, to, today } }
    const asked = { ...where, words, byAmount, after, most: entriesAtOnce + 1 }
    const { entries: rows, found } = await ports.money.entriesFrom(asked)
    const entries = rows.slice(0, entriesAtOnce)
    const last = entries.at(-1)
    return {
      today,
      entries: entries.map(seenEntryOf),
      next: rows.length > entriesAtOnce && last !== undefined ? placeText(last) : null,
      found: after === null ? found : null,
    }
  }

/** What was bought most often lately, to be bought again with one tap. */
export const makeGetOftenBought =
  (ports: {
    money: Pick<MoneyReader, "boughtSince">
  }): UseCase<unknown, { bought: readonly OftenBought[] }> =>
  async (_input, { today }) => ({
    bought: oftenIn(await ports.money.boughtSince(addDays(today, -oftenDays), today)),
  })
