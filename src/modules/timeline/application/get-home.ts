import { entryOf, factsOf, type MoneyReader, type StoredHome } from "@/modules/money/application"
import { lineOf, type NamedLists } from "@/modules/money/domain"
import { addDays, startOf } from "@/shared/date"
import type { UseCase } from "@/shared/use-case"
import { type AddedRow, glanceDays, type Home, type MoneySnapshot, spentByDay } from "../domain"

/** The names of everything, closed and hidden ones too, as an entry of today can be about them. */
function namesIn({ stored }: StoredHome, { accounts }: MoneySnapshot): NamedLists {
  const typeOf = new Map(stored.accounts.map(({ id, typeId }) => [id, typeId]))
  return {
    accounts: accounts.flatMap(({ account }) =>
      account.holder === "me" ? [{ ...account, typeId: typeOf.get(account.id) ?? null }] : [],
    ),
    people: accounts.flatMap(({ account }) => (account.holder === "person" ? [account] : [])),
    categories: stored.categories,
    types: stored.types,
  }
}

/** Everything that Home shows, in one request. The browser works out the figure. */
export const makeGetHome =
  ({ money }: { money: Pick<MoneyReader, "home"> }): UseCase<unknown, Home> =>
  async (_input, { today, timeZone }) => {
    const from = addDays(today, 1 - glanceDays)
    const rows = await money.home({
      ...{ today, from, began: startOf(today, timeZone) },
      // An answer that has run out still says that somebody was asked.
      putOffSince: addDays(today, -365),
    })
    const snapshot = factsOf(rows.stored, today)
    const names = namesIn(rows, snapshot)
    return {
      snapshot,
      addedToday: rows.added.map((row): AddedRow => {
        const { title, tone } = lineOf(entryOf(row), names)
        return { id: row.id, area: "money", title, tone, amount: row.amount }
      }),
      glance: { money: { days: spentByDay(rows.spent, today) } },
      putOff: rows.putOff,
    }
  }
