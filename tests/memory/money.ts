import type { MoneyReader } from "../../src/modules/money/application"
import { latestCheck } from "../../src/modules/money/domain"
import type { Rows } from "../../src/platform/database/tables"
import { invariant } from "../../src/shared/invariant"
import type { MemoryStore } from "./store"

const byPosition = (a: { position: number; id: string }, b: { position: number; id: string }) =>
  a.position - b.position || a.id.localeCompare(b.id)

export const memoryMoneyReader = (store: MemoryStore<Rows>): MoneyReader => ({
  lists: () => {
    const [settings] = store.rows("settings")
    invariant(settings !== undefined, "a store without the row of settings")
    const accounts = store.rows("accounts").sort(byPosition)
    const checks = store.rows("balanceChecks")
    return Promise.resolve({
      types: store.rows("accountTypes").sort(byPosition),
      accounts,
      categories: store.rows("categories").sort(byPosition),
      checks: accounts.flatMap(({ id }) => {
        const last = latestCheck(checks.filter(({ accountId }) => accountId === id))
        return checks.filter((check) => check === last)
      }),
      items: store
        .rows("items")
        .sort((a, b) => b.startsOn.localeCompare(a.startsOn) || a.id.localeCompare(b.id)),
      settings,
    })
  },
  hasLists: () => Promise.resolve(store.rows("accountTypes").length > 0),
})
