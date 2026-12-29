import {
  mainIncomeOf,
  type MoneySnapshot,
  settledDays,
  spentToday,
  startSettings,
  stillHappens,
  waitKey,
} from "@/modules/timeline/domain"
import { addDays, type DateKey, todayIn } from "@/shared/date"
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

/**
 * Since when somebody waits for what has not happened. The row that says so still has its time. One
 * that was never changed is not what somebody said: the app opened the date by itself.
 */
function waitsSince({ settlements, statements, settings }: StoredLists) {
  const reopened = [
    ...settlements
      .filter(({ result }) => result === "reopened")
      .map(({ itemId, date, updatedAt, version }) => {
        return { key: waitKey(itemId, date), updatedAt: version === 1 ? null : updatedAt }
      }),
    ...statements
      .filter((row) => row.reopened)
      .map(({ accountId, statementDate, updatedAt }) => ({
        ...{ key: waitKey(accountId, statementDate), updatedAt },
      })),
  ]
  return Object.fromEntries(
    reopened.map(({ key, updatedAt }) => [
      key,
      updatedAt === null ? null : todayIn(updatedAt, settings.timeZone),
    ]),
  )
}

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
    settings: { ...startSettings, cushion: stored.settings.cushion },
    everydayToday: spentToday(stored.spentToday.map(entryOf), today),
    waitsSince: waitsSince(stored),
    mainIncome: mainIncomeOf(items, today),
  }
}
