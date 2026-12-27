import {
  mainIncomeOf,
  type MoneySnapshot,
  settledDays,
  spentToday,
  startSettings,
  stillHappens,
} from "@/modules/timeline/domain"
import { addDays, type DateKey } from "@/shared/date"
import { type CardBill, cardBills, type Entry } from "../domain"
import { stateOf } from "./items"
import { accountStates, entryOf } from "./listed"
import type { StoredLists } from "./ports"

/** The bills of every card whose statement day has ended, as far back as somebody can pay them. */
export function billsIn(
  stored: StoredLists,
  accounts: MoneySnapshot["accounts"],
  today: DateKey,
): readonly CardBill[] {
  const byCard = new Map<string, Entry[]>()
  for (const row of stored.cardEntries) {
    const entry = entryOf(row)
    for (const id of [row.accountId, row.toAccountId]) {
      if (id === null) continue
      const known = byCard.get(id)
      if (known === undefined) byCard.set(id, [entry])
      else known.push(entry)
    }
  }
  return accounts.flatMap(({ account }) => {
    if (account.holder !== "me" || account.card === null) return []
    const own = ({ accountId }: { accountId: string }) => accountId === account.id
    const record = {
      account: { ...account, card: account.card },
      statements: stored.statements.filter(own),
      checks: stored.cardChecks.filter(own),
      entries: byCard.get(account.id) ?? [],
    }
    return cardBills(record, today)
  })
}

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
export function factsOf(stored: StoredLists, today: DateKey): MoneySnapshot {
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
    bills: billsIn(stored, accounts, today),
    assumed: [...stored.assumed, ...ofBills].map(entryOf),
    settings: startSettings,
    everydayToday: spentToday(stored.spentToday.map(entryOf), today),
    mainIncome: mainIncomeOf(items, today),
  }
}
