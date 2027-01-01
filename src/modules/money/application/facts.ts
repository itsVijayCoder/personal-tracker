import {
  mainIncomeOf,
  type MoneySnapshot,
  settledDays,
  spentToday,
  startSettings,
  stillHappens,
  waitKey,
  withPlans,
} from "@/modules/timeline/domain"
import { addDays, type DateKey, todayIn } from "@/shared/date"
import { cardsIn, upToDate } from "./cards"
import { plansIn, stateOf } from "./items"
import { accountStates } from "./listed"
import type { StoredLists } from "./ports"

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
 * that was never changed has null, as the scheduled job makes such rows for transfers to a card.
 */
function waitsSince({ settlements, statements, settings }: StoredLists) {
  const dayOf = (updatedAt: number) => todayIn(updatedAt, settings.timeZone)
  return Object.fromEntries([
    ...settlements
      .filter(({ result }) => result === "reopened")
      .map(({ itemId, date, updatedAt, version }) => {
        return [waitKey(itemId, date), version === 1 ? null : dayOf(updatedAt)] as const
      }),
    ...statements
      .filter((row) => row.reopened)
      .map(({ accountId, statementDate, updatedAt }) => {
        return [waitKey(accountId, statementDate), dayOf(updatedAt)] as const
      }),
  ])
}

/** Everything that the figures rest on, from the rows of one moment. */
export function factsOf(rows: StoredLists, today: DateKey): MoneySnapshot {
  const stored = upToDate(rows, today)
  const accounts = accountStates(stored, today)
  const recent = addDays(today, -settledDays)
  const items = stored.items
    .map((row) => ({
      ...stateOf(stored, row, today),
      ...(row.status === "ended" && { ended: true }),
    }))
    // One that is over stays while an entry can still take the place of one that was assumed.
    .filter(
      (state) =>
        stillHappens(state, today) ||
        state.settlements.some(
          (one) =>
            (!state.ended && one.date >= recent) ||
            stored.assumed.some(({ id }) => id === one.transactionId),
        ),
    )
  // Those of card bills are among the entries of the cards.
  const ofBills = stored.cardEntries.filter(({ assumed, itemId }) => assumed && itemId === null)
  return withPlans({
    today,
    accounts,
    items,
    ...plansIn(stored),
    details: detailsOf(stored),
    cards: cardsIn(stored, today),
    assumed: [...stored.assumed, ...ofBills],
    settings: { ...startSettings, cushion: stored.settings.cushion },
    everydayToday: spentToday(stored.spentToday, today),
    waitsSince: waitsSince(stored),
    mainIncome: mainIncomeOf(items, today),
  })
}
