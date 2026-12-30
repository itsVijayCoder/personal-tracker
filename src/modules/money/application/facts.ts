import {
  mainIncomeOf,
  type MoneySnapshot,
  settledDays,
  spentToday,
  startSettings,
  stillHappens,
  waitKey,
  withPaidBack,
} from "@/modules/timeline/domain"
import { addDays, type DateKey, todayIn } from "@/shared/date"
import { cardsIn, upToDate } from "./cards"
import { partsOf, stateOf } from "./items"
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
 * that was never changed has null, as the scheduled job makes such rows for transfers to a card. Of
 * what is paid in parts, the last part says that the rest has not, unless somebody said so later.
 */
function waitsSince(stored: StoredLists) {
  const { items, settlements, statements, settings } = stored
  const dayOf = (updatedAt: number) => todayIn(updatedAt, settings.timeZone)
  const inParts = new Map(
    items.flatMap((item) => {
      const paid = partsOf(stored, item).map(({ updatedAt }) => updatedAt)
      return paid.length === 0
        ? []
        : [[waitKey(item.id, item.startsOn), Math.max(...paid)] as const]
    }),
  )
  return Object.fromEntries([
    ...Array.from(inParts, ([key, last]) => [key, dayOf(last)] as const),
    ...settlements
      .filter(({ result }) => result === "reopened")
      .map(({ itemId, date, updatedAt, version }) => {
        const key = waitKey(itemId, date)
        const last = inParts.get(key)
        if (last !== undefined) return [key, dayOf(Math.max(last, updatedAt))] as const
        return [key, version === 1 ? null : dayOf(updatedAt)] as const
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
    .filter(({ status }) => status === "active")
    .map((row) => stateOf(stored, row, today))
    // One that is over stays while an entry can still take the place of one that was assumed. What
    // was paid back in parts comes back when one of them changes, however old it is.
    .filter(
      (state) =>
        stillHappens(state, today) ||
        state.settlements.some(({ date }) => date >= recent) ||
        (state.plan?.parts.length ?? 0) > 0,
    )
  // Those of card bills are among the entries of the cards.
  const ofBills = stored.cardEntries.filter(({ assumed, itemId }) => assumed && itemId === null)
  return withPaidBack({
    today,
    accounts,
    items,
    details: detailsOf(stored),
    cards: cardsIn(stored, today),
    assumed: [...stored.assumed, ...ofBills],
    settings: { ...startSettings, cushion: stored.settings.cushion },
    everydayToday: spentToday(stored.spentToday, today),
    waitsSince: waitsSince(stored),
    mainIncome: mainIncomeOf(items, today),
  })
}
