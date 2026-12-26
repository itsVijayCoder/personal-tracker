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
    const statements = store.rows("cardStatements")
    return Promise.resolve({
      types: store.rows("accountTypes").sort(byPosition),
      accounts,
      categories: store.rows("categories").sort(byPosition),
      checks: accounts.flatMap(({ id }) => {
        const last = latestCheck(checks.filter(({ accountId }) => accountId === id))
        return checks.filter((check) => check === last)
      }),
      statements: accounts.flatMap(({ id }) =>
        statements
          .filter(({ accountId }) => accountId === id)
          .sort((a, b) => b.statementDate.localeCompare(a.statementDate))
          .slice(0, 1),
      ),
      usedIds: accounts
        .map(({ id }) => id)
        .filter((id) =>
          [checks, statements].some(
            (rows) => rows.filter(({ accountId }) => accountId === id).length > 1,
          ),
        ),
      items: store
        .rows("items")
        .sort((a, b) => b.startsOn.localeCompare(a.startsOn) || a.id.localeCompare(b.id)),
      settings,
    })
  },
  hasLists: () => Promise.resolve(store.rows("accountTypes").length > 0),
})
