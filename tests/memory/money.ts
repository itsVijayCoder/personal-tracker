import type { MoneyReader } from "../../src/modules/money/application"
import {
  type BehaviourId,
  behaviourOf,
  countsAfter,
  type EntrySum,
  latestCheck,
  manyUses,
} from "../../src/modules/money/domain"
import type { Rows } from "../../src/platform/database/tables"
import { invariant } from "../../src/shared/invariant"
import type { MemoryStore } from "./store"

const byPosition = (a: { position: number; id: string }, b: { position: number; id: string }) =>
  a.position - b.position || a.id.localeCompare(b.id)

const addsInterest = (id: BehaviourId | null) => id !== null && behaviourOf(id).addsInterest

export const memoryMoneyReader = (store: MemoryStore<Rows>): MoneyReader => {
  const lists: MoneyReader["lists"] = (today) => {
    const [settings] = store.rows("settings")
    invariant(settings !== undefined, "a store without the row of settings")
    const accounts = store.rows("accounts").sort(byPosition)
    const checks = store.rows("balanceChecks")
    const statements = store.rows("cardStatements")
    const lastOf = (id: string) => latestCheck(checks.filter(({ accountId }) => accountId === id))
    const entries = store.rows("transactions")
    const past = entries.filter(({ date }) => date <= today)
    const touches = (entry: (typeof entries)[number], id: string) =>
      entry.accountId === id || entry.toAccountId === id
    const loans = accounts.filter(({ behaviour }) => addsInterest(behaviour))
    const inCategory = Map.groupBy(entries, ({ categoryId }) => categoryId)
    inCategory.delete(null)
    return Promise.resolve({
      types: store.rows("accountTypes").sort(byPosition),
      accounts,
      categories: store.rows("categories").sort(byPosition),
      checks: accounts.flatMap(({ id }) => {
        const last = lastOf(id)
        return checks.filter((check) => check === last)
      }),
      sums: accounts.flatMap(({ id, behaviour }): EntrySum[] => {
        const last = lastOf(id)
        if (last === null || addsInterest(behaviour)) return []
        return past
          .filter((row) => touches(row, id) && countsAfter(last, { ...row, goalId: null }))
          .map((row) => ({ ...row, countedFor: id }))
      }),
      loanEntries: past.filter((row) => loans.some(({ id }) => touches(row, id))),
      entryUses: Array.from(inCategory, ([categoryId, rows]) => ({
        categoryId: categoryId ?? "",
        entries: Math.min(rows.length, manyUses),
      })),
      statements: accounts.flatMap(({ id }) =>
        statements
          .filter(({ accountId }) => accountId === id)
          .sort((a, b) => b.statementDate.localeCompare(a.statementDate))
          .slice(0, 1),
      ),
      usedIds: accounts
        .map(({ id }) => id)
        .filter(
          (id) =>
            [checks, statements].some(
              (rows) => rows.filter(({ accountId }) => accountId === id).length > 1,
            ) || entries.some((entry) => touches(entry, id)),
        ),
      items: store
        .rows("items")
        .sort((a, b) => b.startsOn.localeCompare(a.startsOn) || a.id.localeCompare(b.id)),
      words: store
        .rows("categoryWords")
        .sort((a, b) => a.updatedAt - b.updatedAt || a.id.localeCompare(b.id)),
      settings,
    })
  }
  return {
    lists,
    listsAndEntry: async (today, entryId) => ({
      stored: await lists(today),
      entry: store.rows("transactions").find(({ id }) => id === entryId) ?? null,
    }),
    entry: (id) => Promise.resolve(store.rows("transactions").find((one) => one.id === id) ?? null),
    entriesIn: (categoryIds) =>
      Promise.resolve(
        store
          .rows("transactions")
          .flatMap(({ id, categoryId }) =>
            categoryId !== null && categoryIds.includes(categoryId) ? [{ id, categoryId }] : [],
          ),
      ),
    boughtSince: (from, today) => {
      const all = store.rows("categories")
      const isShown = (id: string | null): boolean => {
        const found = all.find((one) => one.id === id)
        return (
          found !== undefined &&
          !found.hidden &&
          (found.parentId === null || isShown(found.parentId))
        )
      }
      const own = store.rows("accounts").filter(({ holder }) => holder === "me")
      return Promise.resolve(
        store
          .rows("transactions")
          .filter(
            ({ kind, itemId, date, categoryId, accountId }) =>
              kind === "out" &&
              itemId === null &&
              date >= from &&
              date <= today &&
              isShown(categoryId) &&
              own.some(({ id }) => id === accountId),
          )
          .sort(
            (a, b) =>
              b.date.localeCompare(a.date) || b.enteredAt - a.enteredAt || b.id.localeCompare(a.id),
          )
          .map(({ id, accountId, categoryId, note, amount }) => ({
            ...{ id, accountId, categoryId, note, amount },
          })),
      )
    },
    hasLists: () => Promise.resolve(store.rows("categories").length > 0),
  }
}
