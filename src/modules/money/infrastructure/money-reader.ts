import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gte,
  inArray,
  isNull,
  lte,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm"
import type { BatchResponse } from "drizzle-orm/batch"
import { alias, union, unionAll } from "drizzle-orm/sqlite-core"
import type { Database } from "@/platform/database/open"
import {
  accounts,
  accountTypes,
  balanceChecks,
  cardStatements,
  categories,
  categoryWords,
  items,
  transactions,
} from "@/platform/database/schema/money"
import { settings } from "@/platform/database/schema/settings"
import type { DateKey } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import type { MoneyReader, StoredLists } from "../application"
import { behaviours, manyUses, type StoredWords } from "../domain"

/** The id of the check that counts for an account: about the latest day, entered last. */
const lastCheck = sql`(
  SELECT id FROM ${balanceChecks} AS seen WHERE seen.account_id = ${accounts.id}
  ORDER BY seen.date DESC, seen.checked_at DESC LIMIT 1
)`

const lastStatement = sql`(
  SELECT id FROM ${cardStatements} AS bill WHERE bill.account_id = ${accounts.id}
  ORDER BY bill.statement_date DESC LIMIT 1
)`

/** Whether an account has a second row in a table, where one came with the account itself. */
const hasMore = (table: typeof balanceChecks | typeof cardStatements) => sql`EXISTS (
  SELECT 1 FROM ${table} AS more WHERE more.account_id = ${accounts.id} LIMIT 1 OFFSET 1
)`

type Side = "accountId" | "toAccountId"
const hasEntry = (side: Side) =>
  sql`EXISTS (SELECT 1 FROM ${transactions} WHERE ${transactions[side]} = ${accounts.id})`
const isUsed = sql`${or(
  hasMore(balanceChecks),
  hasMore(cardStatements),
  hasEntry("accountId"),
  hasEntry("toAccountId"),
)}`.mapWith(Boolean)

/** In a list of columns Drizzle leaves the table out, and another table here has an `id` too. */
const ownCategory = sql`${categories}.${sql.identifier(categories.id.name)}`
const entriesOfCategory = sql<number>`(
  SELECT count(*) FROM (
    SELECT 1 FROM ${transactions} AS used WHERE used.category_id = ${ownCategory} LIMIT ${manyUses}
  )
)`

/** The words of a category come with it, as a request has only so many statements. */
const wordsOfCategory = sql`(
  SELECT json_group_array(json_object(${sql.join(
    Object.entries(getTableColumns(categoryWords)).map(
      ([field, column]) => sql`${sql.raw(`'${field}'`)}, word.${sql.identifier(column.name)}`,
    ),
    sql`, `,
  )})) FROM ${categoryWords} AS word WHERE word.category_id = ${ownCategory}
)`.mapWith((json: string) => JSON.parse(json) as StoredWords[])

const loans = behaviours.filter(({ addsInterest }) => addsInterest).map(({ id }) => id)
const isLoan = inArray(accounts.behaviour, loans)
/** A person has no behaviour at all. */
const isNoLoan = or(isNull(accounts.behaviour), notInArray(accounts.behaviour, loans))

/** `countsAfter` of the rules, for one side of an entry. A test holds the two together. */
function countsAfterCheck(side: Side): SQL {
  const { date, enteredAt, beforeCheck, toBeforeCheck, nextBill } = transactions
  const { date: checked, checkedAt, ofStatement } = balanceChecks
  const known = side === "accountId" ? beforeCheck : toBeforeCheck
  const since = sql`(${date} > ${checked} OR (${enteredAt} > ${checkedAt} AND NOT ${known}))`
  if (side === "toAccountId") return sql`${date} >= ${checked} AND ${since}`
  // The day of a statement is in every month, so the one before is a calendar month earlier.
  const before = sql`date(${checked}, '-1 month')`
  return sql`${date} >= CASE WHEN ${ofStatement} THEN ${before} ELSE ${checked} END
    AND ((${date} >= ${checked} AND ${since})
      OR (${ofStatement} AND ${nextBill} AND ${date} > ${before} AND ${date} <= ${checked}))`
}

/*
 * The cross joins below are there for SQLite, which never changes their order. Otherwise it starts
 * from every entry up to today, and not from the few accounts.
 */

/** What changed each account since its last check, added up, so that `effect` can finish it. */
const sumsOf = (database: Database, side: Side, today: DateKey) =>
  database
    .select({
      countedFor: accounts.id,
      kind: transactions.kind,
      accountId: transactions.accountId,
      toAccountId: transactions.toAccountId,
      amount: sql<number>`sum(${transactions.amount})`.as("amount"),
    })
    .from(accounts)
    .innerJoin(balanceChecks, eq(balanceChecks.id, lastCheck))
    .crossJoin(transactions)
    .where(
      and(
        eq(transactions[side], accounts.id),
        isNoLoan,
        lte(transactions.date, today),
        countsAfterCheck(side),
      ),
    )
    .groupBy(accounts.id, transactions.kind, transactions.accountId, transactions.toAccountId)

const loanEntriesOf = (database: Database, side: Side, today: DateKey) =>
  database
    .select(getTableColumns(transactions))
    .from(accounts)
    .innerJoin(balanceChecks, eq(balanceChecks.id, lastCheck))
    .crossJoin(transactions)
    .where(
      and(
        eq(transactions[side], accounts.id),
        isLoan,
        sql`${transactions.date} >= ${balanceChecks.date}`,
        lte(transactions.date, today),
      ),
    )

/** Every read behind the lists, for one batch. */
const listReads = (database: Database, today: DateKey) =>
  [
    database.select().from(accountTypes).orderBy(asc(accountTypes.position), accountTypes.id),
    database
      .select({ account: accounts, isUsed })
      .from(accounts)
      .orderBy(asc(accounts.position), accounts.id),
    database
      .select({ category: categories, entries: entriesOfCategory, words: wordsOfCategory })
      .from(categories)
      .orderBy(asc(categories.position), categories.id),
    database
      .select(getTableColumns(balanceChecks))
      .from(accounts)
      .innerJoin(balanceChecks, eq(balanceChecks.id, lastCheck)),
    unionAll(sumsOf(database, "accountId", today), sumsOf(database, "toAccountId", today)),
    // One between two loans is found from both sides, and is one entry.
    union(
      loanEntriesOf(database, "accountId", today),
      loanEntriesOf(database, "toAccountId", today),
    ),
    database
      .select(getTableColumns(cardStatements))
      .from(accounts)
      .innerJoin(cardStatements, eq(cardStatements.id, lastStatement)),
    database.select().from(items).orderBy(desc(items.startsOn), items.id),
    database.select().from(settings),
  ] as const

function toStored([
  types,
  own,
  all,
  checks,
  sums,
  loanEntries,
  statements,
  planned,
  [row],
]: BatchResponse<ReturnType<typeof listReads>>): StoredLists {
  invariant(row !== undefined, "a database without its first rows")
  return {
    types,
    accounts: own.map(({ account }) => account),
    categories: all.map(({ category }) => category),
    checks,
    sums,
    loanEntries,
    entryUses: all
      .filter(({ entries }) => entries > 0)
      .map(({ category, entries }) => ({ categoryId: category.id, entries })),
    statements,
    usedIds: own.filter((one) => one.isUsed).map(({ account }) => account.id),
    items: planned,
    words: all
      .flatMap(({ words }) => words)
      .toSorted((one, other) => one.updatedAt - other.updatedAt || (one.id < other.id ? -1 : 1)),
    settings: row,
  }
}

/** More than anybody buys in a few weeks, so that a wrong entry of thousands stays cheap. */
const mostBought = 500

export const makeMoneyReader = (database: Database): MoneyReader => ({
  lists: async (today) => toStored(await database.batch(listReads(database, today))),
  listsAndEntry: async (today, entryId) => {
    const [[entry = null], ...rows] = await database.batch([
      database.select().from(transactions).where(eq(transactions.id, entryId)),
      ...listReads(database, today),
    ])
    return { stored: toStored(rows), entry }
  },
  entry: async (id) => {
    const [entry = null] = await database.select().from(transactions).where(eq(transactions.id, id))
    return entry
  },
  entriesIn: async (categoryIds) => {
    const rows = await database
      .select({ id: transactions.id, categoryId: transactions.categoryId })
      .from(transactions)
      .where(inArray(transactions.categoryId, [...categoryIds]))
    return rows.flatMap(({ id, categoryId }) => (categoryId === null ? [] : [{ id, categoryId }]))
  },
  boughtSince: (from, today) => {
    const main = alias(categories, "main")
    const { id, accountId, categoryId, note, amount, date, enteredAt } = transactions
    return (
      database
        .select({ id, accountId, categoryId, note, amount })
        .from(transactions)
        // From the entries of these days, and not from each account and all it ever paid.
        .crossJoin(accounts)
        .crossJoin(categories)
        .leftJoin(main, eq(main.id, categories.parentId))
        .where(
          and(
            gte(date, from),
            lte(date, today),
            eq(transactions.kind, "out"),
            // The plus keeps SQLite from the index of items, where nearly every entry has none.
            sql`+${transactions.itemId} IS NULL`,
            eq(accounts.id, accountId),
            eq(categories.id, categoryId),
            eq(accounts.holder, "me"),
            eq(categories.hidden, false),
            or(isNull(main.id), eq(main.hidden, false)),
          ),
        )
        .orderBy(desc(date), desc(enteredAt), desc(id))
        .limit(mostBought)
    )
  },
  // Not the types, which can all be removed. "Other" always stays.
  hasLists: async () =>
    (await database.select({ id: categories.id }).from(categories).limit(1)).length > 0,
})
