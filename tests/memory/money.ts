import type { KnownEntry, MoneyReader, OldBill, ToCard } from "../../src/modules/money/application"
import {
  type BehaviourId,
  behaviourOf,
  countsAfter,
  endOfRow,
  type EntryPlace,
  type EntrySum,
  isFound,
  isShown,
  lastBills,
  latestCheck,
  manyUses,
  type MonthEntry,
  mostBiggest,
  shortWith,
  spentIn,
} from "../../src/modules/money/domain"
import {
  mostAdded,
  salariesDue,
  settledDays,
  settledState,
  type SpentSum,
} from "../../src/modules/timeline/domain"
import type { Rows } from "../../src/platform/database/tables"
import { addDays, type DateKey } from "../../src/shared/date"
import { invariant } from "../../src/shared/invariant"
import type { MemoryStore } from "./store"

const byPosition = (a: { position: number; id: string }, b: { position: number; id: string }) =>
  a.position - b.position || a.id.localeCompare(b.id)

/** The order of the list of entries. */
const latestFirst = (a: EntryPlace, b: EntryPlace) =>
  b.date.localeCompare(a.date) || b.enteredAt - a.enteredAt || b.id.localeCompare(a.id)

const addsInterest = (id: BehaviourId | null) => id !== null && behaviourOf(id).addsInterest

const saysMore = ({ confirmed, reopened, amount }: Rows["cardStatements"]) =>
  confirmed || reopened || amount !== 0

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
    const cards = new Set(accounts.flatMap((one) => (one.statementDay === null ? [] : [one.id])))
    const settlements = store.rows("settlements")
    const items = store.rows("items")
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
          .filter((row) => touches(row, id) && countsAfter(last, row))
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
          .slice(0, lastBills),
      ),
      // All there are, which is more than the database reads and must come to the same.
      cardChecks: checks.filter(({ accountId }) => cards.has(accountId)),
      cardEntries: past.filter(
        ({ accountId, toAccountId }) => cards.has(accountId) || cards.has(toAccountId ?? ""),
      ),
      usedIds: accounts
        .map(({ id }) => id)
        .filter(
          (id) =>
            checks.filter(({ accountId }) => accountId === id).length > 1 ||
            statements.filter((row) => row.accountId === id && saysMore(row)).length > 1 ||
            entries.some((entry) => touches(entry, id)) ||
            statements.some((row) => row.paidFromId === id && saysMore(row)) ||
            settlements.some(({ itemId }) =>
              items.some((item) => item.id === itemId && item.toAccountId === id),
            ),
        ),
      items: items.toSorted(
        (a, b) => b.startsOn.localeCompare(a.startsOn) || a.id.localeCompare(b.id),
      ),
      settlements: items.flatMap((item) => {
        const own = settlements.filter(({ itemId }) => itemId === item.id)
        return settledState(item, own, today).settlements
      }),
      assumed: entries.filter(
        ({ id, assumed }) =>
          assumed &&
          settlements.some(
            ({ transactionId, date }) =>
              transactionId === id && date >= addDays(today, -settledDays),
          ),
      ),
      // All there are, which is more than the database reads and must come to the same.
      payments: past.filter(({ personSince }) => personSince !== null),
      uses: store
        .rows("usage")
        .sort((a, b) => b.weekOf.localeCompare(a.weekOf))
        .filter(({ itemId }, index, all) => {
          return all.slice(0, index).filter((one) => one.itemId === itemId).length < 6
        }),
      spentToday: entries.filter(
        ({ kind, itemId, date }) => kind === "out" && itemId === null && date === today,
      ),
      goals: store.rows("goals").sort(byPosition),
      goalSums: past.flatMap(({ goalId, ...row }) => (goalId === null ? [] : [{ ...row, goalId }])),
      goalsCorrected: store.rows("goalCorrections"),
      goalsShort: shortWith([], store.rows("goalCorrections")),
      usedGoalIds: store
        .rows("goals")
        .map(({ id }) => id)
        .filter((id) =>
          [...entries, ...items, ...store.rows("goalCorrections")].some(
            ({ goalId }) => goalId === id,
          ),
        ),
      words: store
        .rows("categoryWords")
        .sort((a, b) => a.updatedAt - b.updatedAt || a.id.localeCompare(b.id)),
      settings,
    })
  }
  const salaries = () =>
    salariesDue(
      store.rows("items").map((item) => ({
        item: item,
        settlements: store.rows("settlements").filter(({ itemId }) => itemId === item.id),
      })),
    )
  const partsOf = (main: string) =>
    new Set<string | null>(
      store
        .rows("categories")
        .flatMap(({ id, parentId }) => (id === main || parentId === main ? [id] : [])),
    )
  const isWithin = (date: DateKey, { from, to }: { from: DateKey; to: DateKey }) =>
    date >= from && date <= to
  const known = (id: string | null): KnownEntry | null => {
    const row = store.rows("transactions").find((one) => one.id === id)
    if (row === undefined) return null
    const pays = ({ transactionId }: { transactionId: string | null }) => transactionId === id
    return {
      row,
      settlement: store.rows("settlements").find(pays) ?? null,
    }
  }
  const oldBills = (transfer: ToCard): OldBill[] =>
    store
      .rows("cardStatements")
      .filter(
        (row) => row.accountId === transfer?.toAccountId && row.statementDate <= transfer.date,
      )
      .sort((a, b) => b.statementDate.localeCompare(a.statementDate))
      .slice(0, 2)
      .flatMap((statement) => {
        const payment = store
          .rows("transactions")
          .find(
            (row) =>
              row.toAccountId === statement.accountId &&
              row.date === statement.dueDate &&
              row.assumed &&
              row.itemId === null,
          )
        return payment === undefined ? [] : [{ statement, payment }]
      })
  return {
    lists,
    home: async ({ today, from, began, putOffSince }) => ({
      stored: await lists(today),
      added: store
        .rows("transactions")
        .filter(({ enteredAt, assumed }) => enteredAt >= began && !assumed)
        .sort((a, b) => b.enteredAt - a.enteredAt || b.id.localeCompare(a.id))
        .slice(0, mostAdded),
      spent: store.rows("transactions").flatMap(({ kind, itemId, date, amount }): SpentSum[] => {
        const isSpent = (kind === "out" || kind === "back") && itemId === null
        return isSpent && date >= from && date <= today ? [{ date, kind, amount }] : []
      }),
      putOff: store
        .rows("decisions")
        .flatMap(({ id: key, quietUntil: until, amount }) =>
          until > putOffSince ? [{ key, until, amount }] : [],
        ),
    }),
    listsAndEntry: async (today, entryId, transfer) => ({
      stored: await lists(today),
      entry: known(entryId),
      oldBills: oldBills(transfer),
    }),
    listsAndDate: async (today, { itemId, date }, entryId, transfer) => {
      const settlement =
        store.rows("settlements").find((one) => one.itemId === itemId && one.date === date) ?? null
      const { toAccountId } = store.rows("items").find(({ id }) => id === itemId) ?? {}
      const paidBy = known(settlement?.transactionId ?? null)?.row ?? null
      return {
        ...{ stored: await lists(today), entry: known(entryId), settlement, paidBy },
        oldBills: oldBills(transfer ?? { toAccountId: toAccountId ?? null, date }),
      }
    },
    entry: (id) => {
      const found = known(id)
      return Promise.resolve(found && { row: found.row, due: found.settlement?.date ?? null })
    },
    statementsAbout: (id) =>
      Promise.resolve(
        store
          .rows("cardStatements")
          .filter(({ accountId, paidFromId }) => accountId === id || paidFromId === id),
      ),
    billPaidBy: ({ toAccountId, date: due }) => {
      const statement = store
        .rows("cardStatements")
        .find(({ accountId, dueDate }) => accountId === toAccountId && dueDate === due)
      if (statement === undefined) return Promise.resolve(null)
      const transfers = store
        .rows("transactions")
        .filter(
          (row) =>
            row.toAccountId === toAccountId &&
            row.date >= statement.statementDate &&
            row.date <= endOfRow(statement),
        )
      const checks = store
        .rows("balanceChecks")
        .filter(({ accountId }) => accountId === toAccountId)
      return Promise.resolve({ statement, checks, transfers })
    },
    lookBefore: ({ id, accountId }, today) => {
      const own = store.rows("balanceChecks").filter((one) => one.accountId === accountId)
      const check = latestCheck(own.filter((one) => one.id !== id))
      const past = store
        .rows("transactions")
        .filter((row) => row.accountId === accountId || row.toAccountId === accountId)
        .filter(({ date }) => date <= today)
      const { behaviour = null } = store.rows("accounts").find((one) => one.id === accountId) ?? {}
      const isLoan = addsInterest(behaviour)
      return Promise.resolve(
        check && {
          check,
          sums: past
            .filter((row) => !isLoan && countsAfter(check, row))
            .map((row) => ({ ...row, countedFor: accountId })),
          loanEntries: isLoan ? past : [],
        },
      )
    },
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
      const isOffered = (id: string | null): boolean => {
        const found = all.find((one) => one.id === id)
        return (
          found !== undefined &&
          !found.hidden &&
          (found.parentId === null || isOffered(found.parentId))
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
              isOffered(categoryId) &&
              own.some(({ id }) => id === accountId),
          )
          .sort(latestFirst)
          .map(({ id, accountId, categoryId, note, amount }) => ({
            ...{ id, accountId, categoryId, note, amount },
          })),
      )
    },
    entriesFrom: ({ show, words, byAmount, on, category, days, after, most }) => {
      const due = salaries()
      const lists = {
        accounts: store.rows("accounts"),
        categories: store.rows("categories"),
        byAmount,
      }
      const entries = store
        .rows("transactions")
        .filter((row) => {
          const entry = row
          return (
            isShown(entry, show) &&
            isFound(entry, words, lists) &&
            (on ?? row.date) === row.date &&
            (category === null || partsOf(category).has(row.categoryId)) &&
            (days === null ||
              (row.date <= days.today && isWithin(due.get(row.id) ?? row.date, days)))
          )
        })
        .sort(latestFirst)
        .filter((row) => after === null || latestFirst(after, row) < 0)
      const found = { entries: entries.length, spent: spentIn(entries) }
      return Promise.resolve({
        entries: entries.slice(0, most),
        found: words.length === 0 ? null : found,
      })
    },
    monthFacts: () => {
      const [first = null] = store
        .rows("transactions")
        .map(({ date }) => date)
        .sort()
      return Promise.resolve({
        mainIncome: store.rows("items").filter(({ isMainIncome }) => isMainIncome),
        trackingSince: store.rows("settings")[0]?.trackingSince ?? null,
        firstEntry: first,
      })
    },
    month: ({ month, before, today }) => {
      const past = store.rows("transactions").filter(({ date }) => date <= today)
      const due = salaries()
      return Promise.resolve({
        sums: past.flatMap((row): MonthEntry[] => {
          const date = due.get(row.id) ?? row.date
          if (date >= month.start && date <= month.end) return [{ ...row, date }]
          return row.date >= before.start && row.date <= before.end
            ? [{ ...row, date: before.start }]
            : []
        }),
        accounts: store.rows("accounts"),
        smaller: store.rows("categories"),
        biggest: past
          .filter(({ kind, date }) => kind === "out" && date >= month.start && date <= month.end)
          .sort((a, b) => b.amount - a.amount || latestFirst(a, b))
          .slice(0, mostBiggest),
      })
    },
    history: async (months, today) => {
      const due = salaries()
      const past = store.rows("transactions").filter(({ date }) => date <= today)
      const checks = store.rows("balanceChecks")
      const placeOf = (date: DateKey) =>
        months.findIndex(({ start, end }) => date >= start && date <= end)
      return {
        stored: await lists(today),
        sums: past.map((row) => {
          const place = placeOf(row.date)
          return { ...row, place: place < 0 ? null : place, due: due.get(row.id) ?? null }
        }),
        // All there are, which is more than the database reads and must come to the same.
        checks,
        sinceChecks: checks.flatMap((check) =>
          past
            .filter(
              (row) =>
                row.date <= (months[placeOf(check.date)]?.end ?? "") && countsAfter(check, row),
            )
            .map((row) => ({ ...row, checkId: check.id })),
        ),
        loanEntries: past,
      }
    },
    account: async ({ id, today }) => {
      const past = store
        .rows("transactions")
        .filter((row) => row.accountId === id || row.toAccountId === id)
      const counted = past.filter(({ date }) => date <= today)
      // All there are, as above.
      const checks = store.rows("balanceChecks").filter(({ accountId }) => accountId === id)
      return {
        ...{ stored: await lists(today), checks, loanEntries: counted, sums: counted },
        sinceChecks: checks.flatMap((check) =>
          counted
            .filter((row) => row.date <= check.date && countsAfter(check, row))
            .map((row) => ({ ...row, checkId: check.id })),
        ),
        entries: past.length,
      }
    },
    category: ({ id, months, today }) => {
      const asked = store.rows("categories").find((one) => one.id === id)
      const main = asked?.parentId ?? asked?.id ?? null
      const due = salaries()
      const parts = partsOf(main ?? "")
      return Promise.resolve({
        categoryId: main,
        sums: store.rows("transactions").flatMap((row) => {
          const { categoryId, date, kind, amount, itemId } = row
          if (categoryId === null || !parts.has(categoryId) || date > today) return []
          const place = months.findIndex((month) =>
            isWithin(date, { from: month.start, to: month.end }),
          )
          const about = { categoryId, itemId, kind, amount, entries: 1 }
          return [{ ...about, place: place < 0 ? null : place, due: due.get(row.id) ?? null }]
        }),
      })
    },
    hasLists: () => Promise.resolve(store.rows("categories").length > 0),
  }
}
