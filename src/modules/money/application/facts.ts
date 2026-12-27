import {
  mainIncomeOf,
  type MoneySnapshot,
  settledDays,
  spentToday,
  startSettings,
  stillHappens,
} from "@/modules/timeline/domain"
import { addDays, type DateKey } from "@/shared/date"
import { cardsIn, upToDate } from "./cards"
import { stateOf } from "./items"
import { accountStates } from "./listed"
import type { StoredLists } from "./ports"
import { entryOf } from "./rows"

/** What a screen needs to change each item. The uses of a series are those of its first item. */
const detailsOf = ({ items, uses }: StoredLists): MoneySnapshot["details"] =>
  Object.fromEntries(
    items
      .filter(({ status }) => status === "active")
      .map(({ id, seriesId, version, tracksUse, cancelUrl }) => {
        const own = uses.filter(({ itemId }) => itemId === seriesId)
        const weeks = own.map(({ weekOf, count, version }) => ({ weekOf, count, version }))
        return [id, { version, tracksUse, cancelUrl, uses: weeks }]
      }),
  )

/** Everything that the figures rest on, from the rows of one moment. */
export function factsOf(rows: StoredLists, today: DateKey): MoneySnapshot {
  const stored = upToDate(rows, today)
  const accounts = accountStates(stored, today)
  const recent = addDays(today, -settledDays)
  const items = stored.items
    .filter(({ status }) => status === "active")
    .map((row) => stateOf(stored, row, today))
    // One that is over stays while an entry can still take the place of one that was assumed.
    .filter(
      (state) => stillHappens(state, today) || state.settlements.some(({ date }) => date >= recent),
    )
  // Those of card bills are among the entries of the cards.
  const ofBills = stored.cardEntries.filter(({ assumed, itemId }) => assumed && itemId === null)
  return {
    today,
    accounts,
    items,
    details: detailsOf(stored),
    cards: cardsIn(stored, today),
    assumed: [...stored.assumed, ...ofBills].map(entryOf),
    settings: startSettings,
    everydayToday: spentToday(stored.spentToday.map(entryOf), today),
    mainIncome: mainIncomeOf(items, today),
  }
}
