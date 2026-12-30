import {
  type AnyColumn,
  and,
  asc,
  between,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  not,
  notInArray,
  or,
  type Placeholder,
  type SQL,
  sql,
} from "drizzle-orm"
import type { BatchResponse } from "drizzle-orm/batch"
import { alias, type SQLiteTable, union, unionAll } from "drizzle-orm/sqlite-core"
import type { Database } from "@/platform/database/open"
import { prepareBatch } from "@/platform/database/prepare-batch"
import { decisions } from "@/platform/database/schema/decisions"
import {
  accounts,
  accountTypes,
  balanceChecks,
  cardStatements,
  categories,
  categoryWords,
  goalCorrections,
  goals,
  items,
  settlements,
  transactions,
  usage,
} from "@/platform/database/schema/money"
import { settings } from "@/platform/database/schema/settings"
import { mostAdded, settledDays, type SpentSum } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import type { KnownEntry, MoneyReader, StoredLists, ToCard } from "../application"
import {
  behaviours,
  type EntryFilter,
  type EntryPlace,
  daysLate,
  endOfRow,
  type GoalSum,
  type ShortOfGoal,
  lastBills,
  manyEntries,
  manyUses,
  mostBiggest,
  type SearchWord,
  type Span,
  type StoredEntry,
} from "../domain"

/** The day of a request. The statements are written before there is one. */
const today = sql.placeholder("today")

/** The id of the check that counts for an account: about the latest day, entered last. */
const lastCheck = sql`(
  SELECT id FROM ${balanceChecks} AS seen WHERE seen.account_id = ${accounts.id}
  ORDER BY seen.date DESC, seen.checked_at DESC LIMIT 1
)`

/**
 * Rows of another table that belong to a row, in one value, as a request has only so many
 * statements. `from` calls them `one`, and can use what is worked out in `first`.
 */
function rowsOf<Table extends SQLiteTable>(table: Table, from: SQL, first?: SQL) {
  const columns = Object.entries(getTableColumns(table))
  const values = columns.map(([, { name }]) => sql`one.${sql.identifier(name)}`)
  return sql`(${first === undefined ? sql`` : sql`WITH ${first} `}SELECT json_group_array(
    json_array(${sql.join(values, sql`, `)})) FROM ${from})`.mapWith((json: string) =>
    (JSON.parse(json) as unknown[][]).map((row) => {
      const fields = columns.map(([field, column], index) => {
        const value = row[index] ?? null
        return [field, value === null ? null : column.mapFromDriverValue(value)]
      })
      return Object.fromEntries(fields) as Table["$inferSelect"]
    }),
  )
}

/** Whether an account has more than one row, where that came with the account itself. */
const hasMore = (rows: SQL) => sql`EXISTS (
  SELECT 1 FROM ${rows} AND more.account_id = ${accounts.id} LIMIT 1 OFFSET 1
)`
/** A bill that had something to pay, or of which somebody said something. Others only keep days. */
const saysMore = sql`(more.confirmed OR more.reopened OR more.amount <> 0)`

type Side = "accountId" | "toAccountId"
const hasEntry = (side: Side) =>
  sql`EXISTS (SELECT 1 FROM ${transactions} WHERE ${transactions[side]} = ${accounts.id})`
const isUsed = sql`${or(
  hasMore(sql`${balanceChecks} AS more WHERE true`),
  hasMore(sql`${cardStatements} AS more WHERE ${saysMore}`),
  hasEntry("accountId"),
  hasEntry("toAccountId"),
  // It paid a bill of a card that another account pays since.
  sql`EXISTS (SELECT 1 FROM ${cardStatements} AS more
    WHERE more.paid_from_id = ${accounts.id} AND ${saysMore})`,
  // Of the payment that came with a loan, once somebody has said something about a date of it.
  sql`EXISTS (SELECT 1 FROM ${settlements} INNER JOIN ${items} ON ${items.id} = ${settlements.itemId}
    WHERE ${items.toAccountId} = ${accounts.id})`,
)}`.mapWith(Boolean)

/** In a list of columns Drizzle leaves the table out, and another table here has an `id` too. */
const ownCategory = sql`${categories}.${sql.identifier(categories.id.name)}`
const entriesOfCategory = sql<number>`(
  SELECT count(*) FROM (
    SELECT 1 FROM ${transactions} AS used WHERE used.category_id = ${ownCategory} LIMIT ${manyUses}
  )
)`

const wordsOfCategory = rowsOf(
  categoryWords,
  sql`${categoryWords} AS one WHERE one.category_id = ${ownCategory}`,
)

const ownItem = sql`${items}.${sql.identifier(items.id.name)}`
const settledFrom = sql`min(
  coalesce((SELECT max(past.date) FROM ${settlements} AS past
    WHERE past.item_id = ${ownItem} AND past.past_settled = 1), ''),
  date(${today}, ${`-${String(settledDays)} days`}))`
/** What `settledState` of the rules keeps. A test holds the two together. */
const settlementsOfItem = rowsOf(
  settlements,
  sql`(
    SELECT * FROM ${settlements} AS late
    WHERE late.item_id = ${ownItem} AND late.date >= ${settledFrom}
    UNION ALL
    SELECT * FROM ${settlements} AS back
    WHERE back.item_id = ${ownItem} AND back.result = 'reopened' AND back.date < ${settledFrom}
  ) AS one`,
)
const assumedForItem = rowsOf(
  transactions,
  sql`${settlements} AS known CROSS JOIN ${transactions} AS one
    WHERE known.item_id = ${ownItem} AND known.date >= date(${today}, ${`-${String(settledDays)} days`})
      AND one.id = known.transaction_id AND one.assumed`,
)
/** This week, the four before it, and one more. */
const weeksOfUse = 6
const usesOfItem = rowsOf(
  usage,
  sql`(
    SELECT * FROM ${usage} AS used WHERE used.item_id = ${ownItem}
    ORDER BY used.week_of DESC LIMIT ${weeksOfUse}
  ) AS one`,
)

const listOf = <T>(json: string) => JSON.parse(json) as T[]
/**
 * What moved what is open with somebody since the oldest plan that goes on. One that ended after that
 * plan began took its share of the payments before, so these are needed from its own beginning on.
 */
const ofPlans = {
  payments: rowsOf(
    transactions,
    sql`${transactions} AS one WHERE one.date <= ${today} AND one.person_since > (
      WITH RECURSIVE oldest(at) AS (
        SELECT min(plan.since) FROM ${items} AS plan WHERE plan.status = 'active'
        UNION
        SELECT over.since FROM oldest INNER JOIN ${items} AS over
          ON over.status = 'ended' AND over.since < oldest.at AND over.updated_at > oldest.at
      )
      SELECT min(at) FROM oldest
    )`,
  ),
}
/** Everything about goals, in the values of another row. */
const ofGoals = {
  goals: rowsOf(goals, sql`${goals} AS one`),
  /** Entries of one kind between the same accounts are one row, so that `effect` can finish it. */
  goalSums: sql`(
    SELECT json_group_array(json_array(goal_id, kind, account_id, to_account_id, total)) FROM (
      SELECT put.goal_id, put.kind, put.account_id, put.to_account_id, sum(put.amount) AS total
      FROM ${transactions} AS put WHERE put.goal_id IS NOT NULL AND put.date <= ${today}
      GROUP BY put.goal_id, put.kind, put.account_id, put.to_account_id
    )
  )`.mapWith((json: string) =>
    listOf<[string, GoalSum["kind"], string, string | null, number]>(json).map(
      ([goalId, kind, accountId, toAccountId, amount]): GoalSum => ({
        ...{ goalId, kind, accountId, toAccountId, amount },
      }),
    ),
  ),
  goalsCorrected: sql`(
    SELECT json_group_array(json_array(goal_id, total)) FROM (
      SELECT one.goal_id, sum(one.amount) AS total FROM ${goalCorrections} AS one GROUP BY one.goal_id
    )
  )`.mapWith((json: string) =>
    listOf<[string, number]>(json).map(([goalId, amount]) => ({ goalId, amount })),
  ),
  goalsShort: sql`(
    SELECT json_group_array(json_array(goal_id, transaction_id, total, day, moment)) FROM (
      SELECT one.goal_id, one.transaction_id, sum(one.amount) AS total,
        max(one.date) AS day, max(one.updated_at) AS moment
      FROM ${goalCorrections} AS one WHERE one.transaction_id IS NOT NULL
      GROUP BY one.goal_id, one.transaction_id HAVING total <> 0
    )
  )`.mapWith((json: string) =>
    listOf<[string, string, number, DateKey, number]>(json).map(
      ([goalId, transactionId, amount, date, at]): ShortOfGoal => ({
        ...{ goalId, transactionId, amount, date, at },
      }),
    ),
  ),
  /** Those that something points to. */
  usedGoalIds: sql`(
    SELECT json_group_array(own.id) FROM ${goals} AS own
    WHERE EXISTS (SELECT 1 FROM ${transactions} AS one WHERE one.goal_id = own.id)
      OR EXISTS (SELECT 1 FROM ${items} AS one WHERE one.goal_id = own.id)
      OR EXISTS (SELECT 1 FROM ${goalCorrections} AS one WHERE one.goal_id = own.id)
  )`.mapWith((json: string) => listOf<string>(json)),
}

/** How far from a statement a charge can be that it left for the next one, as in `movedPast`. */
const beforeStatement = sql.raw(`'-${String(daysLate)} days'`)

/** What is stored of the bills that are worked out. */
const billsOfCard = sql`(
  SELECT * FROM ${cardStatements} AS latest WHERE latest.account_id = ${accounts.id}
  ORDER BY latest.statement_date DESC LIMIT ${lastBills}
)`
/**
 * From when on the bills of a card need its checks, and with them its entries. Two bills without a
 * row are of the last two months.
 */
const sinceBills = sql`
  oldest(day) AS MATERIALIZED (
    SELECT min(date(${today}, '-63 days'), coalesce(
      (SELECT min(bill.statement_date) FROM ${billsOfCard} AS bill), ${today}))
  ),
  start(day) AS MATERIALIZED (
    SELECT coalesce((
      SELECT max(known.date) FROM ${balanceChecks} AS known
      WHERE known.account_id = ${accounts.id} AND known.date <= oldest.day
    ), oldest.day) FROM oldest WHERE ${accounts.statementDay} IS NOT NULL
  )`

const checksOfCard = rowsOf(
  balanceChecks,
  sql`start CROSS JOIN ${balanceChecks} AS one
      WHERE one.account_id = ${accounts.id} AND one.date >= start.day`,
  sinceBills,
)
/** What a statement left for the next bill counts after it, though it is some days older. */
const entriesOfCard = rowsOf(
  transactions,
  sql`(
      SELECT gone.* FROM start CROSS JOIN ${transactions} AS gone
      WHERE gone.account_id = ${accounts.id} AND gone.date <= ${today}
        AND gone.date >= date(start.day, ${beforeStatement}) AND (gone.date >= start.day OR gone.next_bill)
      UNION ALL
      SELECT come.* FROM start CROSS JOIN ${transactions} AS come
      WHERE come.to_account_id = ${accounts.id} AND come.date >= start.day AND come.date <= ${today}
    ) AS one`,
  sinceBills,
)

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
  const before = sql`date(${checked}, ${beforeStatement})`
  return sql`${date} >= CASE WHEN ${ofStatement} THEN ${before} ELSE ${checked} END
    AND ((${date} >= ${checked} AND ${since})
      OR (${ofStatement} AND ${nextBill} AND ${date} >= ${before} AND ${date} <= ${checked}))`
}

/*
 * The cross joins below are there for SQLite, which never changes their order. Otherwise it starts
 * from every entry up to today, and not from the few accounts.
 */

/** One look at one account, in the place of the last one of each. */
interface OneLook {
  accountId: string
  checkId: string
}
const checkOf = (look?: OneLook) => eq(balanceChecks.id, look?.checkId ?? lastCheck)
const accountOf = (look?: OneLook) => (look ? eq(accounts.id, look.accountId) : undefined)

/** What changed each account since its last check, added up, so that `effect` can finish it. */
const sumsOf = (database: Database, side: Side, look?: OneLook) =>
  database
    .select({
      countedFor: accounts.id,
      kind: transactions.kind,
      accountId: transactions.accountId,
      toAccountId: transactions.toAccountId,
      amount: sql<number>`sum(${transactions.amount})`.as("amount"),
    })
    .from(accounts)
    .innerJoin(balanceChecks, checkOf(look))
    .crossJoin(transactions)
    .where(
      and(
        accountOf(look),
        eq(transactions[side], accounts.id),
        isNoLoan,
        lte(transactions.date, today),
        countsAfterCheck(side),
      ),
    )
    .groupBy(accounts.id, transactions.kind, transactions.accountId, transactions.toAccountId)

const loanEntriesOf = (database: Database, side: Side, look?: OneLook) =>
  database
    .select(getTableColumns(transactions))
    .from(accounts)
    .innerJoin(balanceChecks, checkOf(look))
    .crossJoin(transactions)
    .where(
      and(
        accountOf(look),
        eq(transactions[side], accounts.id),
        isLoan,
        sql`${transactions.date} >= ${balanceChecks.date}`,
        lte(transactions.date, today),
      ),
    )

const entryId = sql.placeholder("entryId")
const itemId = sql.placeholder("itemId")
const due = sql.placeholder("due")
/** The transfer that is typed, or else the one that the date of the item makes. */
const cardId = sql`coalesce(${sql.placeholder("cardId")}, (
  SELECT planned.to_account_id FROM ${items} AS planned WHERE planned.id = ${itemId}))`
const paidOn = sql`coalesce(${sql.placeholder("paidOn")}, ${due})`
/** The last bills that are stored from before it. On the day of a statement it can be either one. */
const oldBills = sql`(
  SELECT * FROM ${cardStatements} AS old
  WHERE old.account_id = ${cardId} AND old.statement_date <= ${paidOn}
  ORDER BY old.statement_date DESC LIMIT 2
)`
/** One entry and one date of an item, for what is about to be done with them. */
const askedRows = {
  entry: rowsOf(transactions, sql`${transactions} AS one WHERE one.id = ${entryId}`),
  pays: rowsOf(settlements, sql`${settlements} AS one WHERE one.transaction_id = ${entryId}`),
  oldBills: rowsOf(cardStatements, sql`${oldBills} AS one`),
  oldPayments: rowsOf(
    transactions,
    sql`${oldBills} AS paid CROSS JOIN ${transactions} AS one
      WHERE one.to_account_id = paid.account_id AND one.date = paid.due_date
        AND one.assumed AND +one.item_id IS NULL`,
  ),
  // The real statements of their first and last days. With the first check of the card, as the one
  // that it was added with has none of its own.
  oldChecks: rowsOf(
    balanceChecks,
    sql`(
      SELECT known.* FROM ${oldBills} AS paid CROSS JOIN ${balanceChecks} AS known
      WHERE known.account_id = paid.account_id AND known.of_statement AND known.date IN (
        paid.statement_date, coalesce(paid.ends_on, date(paid.statement_date, '+1 month')))
      UNION
      SELECT * FROM (SELECT * FROM ${balanceChecks} AS known
        WHERE known.account_id = ${cardId} ORDER BY known.checked_at LIMIT 1)
    ) AS one`,
  ),
  settled: rowsOf(
    settlements,
    sql`${settlements} AS one WHERE one.item_id = ${itemId} AND one.date = ${due}`,
  ),
  paidBy: rowsOf(
    transactions,
    sql`${settlements} AS known CROSS JOIN ${transactions} AS one
      WHERE known.item_id = ${itemId} AND known.date = ${due} AND one.id = known.transaction_id`,
  ),
}
const nothingFound = {
  ...{ entry: [], pays: [], oldBills: [], oldPayments: [], oldChecks: [], settled: [] },
  paidBy: [],
}
/** The values of a request that asks for none of them. */
const nothingAsked = {
  entryId: null,
  itemId: null,
  due: null,
  cardId: null,
  paidOn: null,
}
const askedFor = (transfer: ToCard) =>
  transfer === null ? {} : { cardId: transfer.toAccountId, paidOn: transfer.date }

/** What the balances of all but loans rest on. */
const accountReads = (database: Database) =>
  ({
    typesAndAccounts: [
      database.select().from(accountTypes).orderBy(asc(accountTypes.position), accountTypes.id),
      database
        .select({
          account: accounts,
          isUsed,
          statements: rowsOf(cardStatements, sql`${billsOfCard} AS one`),
          checks: checksOfCard,
          entries: entriesOfCard,
        })
        .from(accounts)
        .orderBy(asc(accounts.position), accounts.id),
    ],
    checksAndSums: [
      database
        .select(getTableColumns(balanceChecks))
        .from(accounts)
        .innerJoin(balanceChecks, eq(balanceChecks.id, lastCheck)),
      unionAll(sumsOf(database, "accountId"), sumsOf(database, "toAccountId")),
    ],
  }) as const

/** Every read behind the lists, for one batch. It needs values for `today` and what is asked. */
const listReads = (database: Database) => {
  const { typesAndAccounts, checksAndSums } = accountReads(database)
  return [
    ...typesAndAccounts,
    database
      .select({ category: categories, entries: entriesOfCategory, words: wordsOfCategory })
      .from(categories)
      .orderBy(asc(categories.position), categories.id),
    ...checksAndSums,
    // One between two loans is found from both sides, and is one entry.
    union(loanEntriesOf(database, "accountId"), loanEntriesOf(database, "toAccountId")),
    database
      .select({
        item: items,
        settlements: settlementsOfItem,
        assumed: assumedForItem,
        uses: usesOfItem,
      })
      .from(items)
      .orderBy(desc(items.startsOn), items.id),
    database
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.date, today),
          eq(transactions.kind, "out"),
          // The plus keeps SQLite from the index of items, where nearly every entry has none.
          sql`+${transactions.itemId} IS NULL`,
        ),
      ),
    // The one row of settings brings the goals, what was paid back and what was asked for, so that
    // these are no statements of their own.
    database.select({ settings, ...askedRows, ...ofGoals, ...ofPlans }).from(settings),
  ] as const
}

type Reads = BatchResponse<ReturnType<typeof listReads>>

/** Months in one value, each with its first and last day. The key of one is its place. */
const spans = sql`json_each(${sql.placeholder("spans")}) AS span`
const spanPlace = sql<number>`span.key`
const spanStart = sql<DateKey>`span.value ->> 0`
const spanEnd = sql<DateKey>`min(span.value ->> 1, ${today})`
const inSpan = (date: AnyColumn) => sql`${date} BETWEEN ${spanStart} AND ${spanEnd}`
const asSpans = (months: readonly Span[]) =>
  JSON.stringify(months.map(({ start, end }) => [start, end]))

const addedUp = {
  kind: transactions.kind,
  accountId: transactions.accountId,
  toAccountId: transactions.toAccountId,
  amount: sql<number>`sum(${transactions.amount})`.as("amount"),
}

/** The day a salary was due that an entry brought. Only income is looked up. */
const dueDate = sql<DateKey | null>`CASE WHEN ${transactions.kind} = 'in' THEN (
  SELECT known.date FROM ${settlements} AS known CROSS JOIN ${items} AS main
  WHERE known.transaction_id = ${transactions.id} AND main.id = known.item_id AND main.is_main_income
) END`
const firstDay = sql.placeholder("from")
const lastDay = sql.placeholder("to")
/** Salaries that were due on one of these days and came on another one. */
const cameOutside = and(
  items.isMainIncome,
  eq(settlements.itemId, items.id),
  between(settlements.date, firstDay, lastDay),
  eq(transactions.id, settlements.transactionId),
  lte(transactions.date, today),
  not(between(transactions.date, firstDay, lastDay)),
)

const monthReads = (database: Database) => {
  const { id, holder, behaviour } = accounts
  const { categoryId, itemId } = transactions
  const rest = { categoryId, itemId, ...addedUp }
  // The month before is only compared as a whole.
  const day = sql<DateKey>`CASE ${spanPlace} WHEN 0 THEN coalesce(${dueDate}, ${transactions.date})
    ELSE ${spanStart} END`
  return [
    unionAll(
      database
        .select({ date: day.as("date"), ...rest })
        .from(spans)
        .crossJoin(transactions)
        .where(inSpan(transactions.date))
        .groupBy(sql`1, 2, 3, 4, 5, 6`),
      database
        .select({ date: sql<DateKey>`${settlements.date}`.as("date"), ...rest })
        .from(items)
        .crossJoin(settlements)
        .crossJoin(transactions)
        .where(cameOutside)
        .groupBy(transactions.id),
    ),
    database.select({ id, holder, behaviour }).from(accounts),
    database
      .select({ id: categories.id, parentId: categories.parentId })
      .from(categories)
      .where(isNotNull(categories.parentId)),
    database
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.kind, "out"),
          between(transactions.date, firstDay, lastDay),
          lte(transactions.date, today),
        ),
      )
      .orderBy(desc(transactions.amount), desc(transactions.date), desc(transactions.id))
      .limit(mostBiggest),
  ] as const
}

/** The check that says what an account had at the end of a month, and the one nearest to before. */
const saysMonth = (order: SQL) => sql`(
  SELECT id FROM ${balanceChecks} AS seen
  WHERE seen.account_id = ${accounts.id} AND seen.date BETWEEN ${spanStart} AND ${spanEnd}
  ORDER BY ${order}, seen.checked_at DESC LIMIT 1
)`
const sinceChecksOf = (database: Database, side: Side) =>
  database
    .select({ checkId: balanceChecks.id, ...addedUp })
    .from(spans)
    .crossJoin(accounts)
    .crossJoin(balanceChecks)
    .crossJoin(transactions)
    .where(
      and(
        isNoLoan,
        sql`${balanceChecks.id} IN (${saysMonth(sql`seen.date`)}, ${saysMonth(sql`seen.date DESC`)})`,
        eq(transactions[side], accounts.id),
        lte(transactions.date, spanEnd),
        countsAfterCheck(side),
      ),
    )
    .groupBy(sql`1, 2, 3, 4`)

/** The last day before a date on which somebody looked at an account, or the first of all. */
const lookedBy = (date: Placeholder) => sql`coalesce(
  (SELECT max(seen.date) FROM ${balanceChecks} AS seen
    WHERE seen.account_id = ${accounts.id} AND seen.date <= ${date}),
  (SELECT min(seen.date) FROM ${balanceChecks} AS seen WHERE seen.account_id = ${accounts.id}))`
const loanPastOf = (database: Database, side: Side, only?: SQL) =>
  database
    .select(getTableColumns(transactions))
    .from(accounts)
    .crossJoin(transactions)
    .where(
      and(
        only,
        isLoan,
        eq(transactions[side], accounts.id),
        gte(transactions.date, lookedBy(sql.placeholder("before"))),
        lte(transactions.date, today),
      ),
    )

/** The lists as far as a balance rests on them. */
const balanceReads = (database: Database) => {
  const { typesAndAccounts, checksAndSums } = accountReads(database)
  return [
    ...typesAndAccounts,
    ...checksAndSums,
    // What each loan costs is in its payment.
    database
      .select()
      .from(items)
      .where(isNotNull(items.toAccountId))
      .orderBy(desc(items.startsOn), items.id),
    database.select().from(settings),
  ] as const
}
const began = sql.placeholder("began")
/** The checks since the first month began, and the last ones before that. */
const checksSince = (database: Database, only?: SQL) =>
  database
    .select(getTableColumns(balanceChecks))
    .from(accounts)
    .crossJoin(balanceChecks)
    .where(
      and(only, eq(balanceChecks.accountId, accounts.id), gte(balanceChecks.date, lookedBy(began))),
    )

/** What the last months rest on. */
const historyReads = (database: Database) =>
  [
    ...balanceReads(database),
    unionAll(
      database
        .select({
          place: sql<number | null>`${spanPlace}`.as("place"),
          due: dueDate.as("due"),
          ...addedUp,
        })
        .from(spans)
        .crossJoin(transactions)
        // Of the first month only its end is wanted.
        .where(and(gt(spanPlace, 0), inSpan(transactions.date)))
        .groupBy(sql`1, 2, 3, 4, 5`),
      database
        .select({
          place: sql<number | null>`NULL`.as("place"),
          due: sql<DateKey | null>`${settlements.date}`.as("due"),
          ...addedUp,
        })
        .from(items)
        .crossJoin(settlements)
        .crossJoin(transactions)
        .where(cameOutside)
        .groupBy(transactions.id),
    ),
    checksSince(database),
    unionAll(sinceChecksOf(database, "accountId"), sinceChecksOf(database, "toAccountId")),
    // One between two loans is found from both sides, and is one entry.
    union(loanPastOf(database, "accountId"), loanPastOf(database, "toAccountId")),
  ] as const

/** The account or the category that a page is about. */
const theOne = sql.placeholder("theOne")
const sumsByDay = (database: Database, side: Side) =>
  database
    .select({ date: transactions.date, ...addedUp })
    .from(transactions)
    .where(
      and(
        eq(transactions[side], theOne),
        gte(transactions.date, began),
        lte(transactions.date, today),
      ),
    )
    .groupBy(sql`1, 2, 3, 4`)
/** What came after a check, up to the end of its day. */
const sinceOnItsDay = (database: Database, side: Side) =>
  database
    .select({ checkId: balanceChecks.id, ...addedUp })
    .from(balanceChecks)
    .crossJoin(transactions)
    .where(
      and(
        eq(balanceChecks.accountId, theOne),
        gte(balanceChecks.date, began),
        eq(transactions[side], theOne),
        lte(transactions.date, balanceChecks.date),
        countsAfterCheck(side),
      ),
    )
    .groupBy(sql`1, 2, 3, 4`)
const countOf = (side: Side) =>
  sql`(SELECT count(*) FROM (
    SELECT 1 FROM ${transactions} WHERE ${transactions[side]} = ${theOne} LIMIT ${manyEntries}))`

/** What the days of one account rest on. */
const accountPastReads = (database: Database) => {
  const only = eq(accounts.id, theOne)
  return [
    ...balanceReads(database),
    unionAll(sumsByDay(database, "accountId"), sumsByDay(database, "toAccountId")),
    checksSince(database, only),
    unionAll(sinceOnItsDay(database, "accountId"), sinceOnItsDay(database, "toAccountId")),
    union(loanPastOf(database, "accountId", only), loanPastOf(database, "toAccountId", only)),
    database
      .select({
        entries: sql<number>`${countOf("accountId")} + ${countOf("toAccountId")}`,
      })
      .from(settings),
  ] as const
}

/** A main category, and those inside it. */
const inCategory = (main: SQL | string | Placeholder) =>
  or(eq(categories.id, main), eq(categories.parentId, main))

/** What a category came to in the last months. */
const categoryPastReads = (database: Database) => {
  const mainOf = sql`(SELECT coalesce(asked.parent_id, asked.id) FROM ${categories} AS asked
    WHERE asked.id = ${theOne})`
  const rest = {
    kind: transactions.kind,
    categoryId: sql<string>`${transactions.categoryId}`.as("part"),
    itemId: transactions.itemId,
    amount: addedUp.amount,
    entries: sql<number>`count(*)`.as("entries"),
  }
  return [
    database.select({ id: categories.id }).from(categories).where(eq(categories.id, mainOf)),
    unionAll(
      database
        .select({
          place: sql<number | null>`${spanPlace}`.as("place"),
          due: dueDate.as("due"),
          ...rest,
        })
        .from(categories)
        .crossJoin(spans)
        .crossJoin(transactions)
        .where(
          and(
            inCategory(mainOf),
            eq(transactions.categoryId, categories.id),
            inSpan(transactions.date),
          ),
        )
        .groupBy(sql`1, 2, 3, 4, 5`),
      database
        .select({
          place: sql<number | null>`NULL`.as("place"),
          due: sql<DateKey | null>`${settlements.date}`.as("due"),
          ...rest,
        })
        .from(items)
        .crossJoin(settlements)
        .crossJoin(transactions)
        .innerJoin(categories, eq(categories.id, transactions.categoryId))
        .where(and(cameOutside, inCategory(mainOf)))
        .groupBy(transactions.id),
    ),
  ] as const
}

/** The day that an entry counts on: that of a salary is the one it was due on. */
const countedOn = sql`coalesce(${dueDate}, ${transactions.date})`
type Days = { from: DateKey; to: DateKey; today: DateKey } | null
/** What is there by today, and counts on one of these days. */
const isWithin = (date: SQL, days: Days) =>
  days === null
    ? undefined
    : and(between(date, days.from, days.to), lte(transactions.date, days.today))

/** The entries of a category that count on some days. */
function ofCategory(database: Database, main: string, days: Days, isWanted?: SQL) {
  // The name keeps the order from meaning the id of the category.
  const entry = {
    ...getTableColumns(transactions),
    id: sql<string>`${transactions.id}`.as("id"),
  }
  const part = (kind: "out" | "in", date: SQL) =>
    database
      .select(entry)
      .from(categories)
      .crossJoin(transactions)
      .where(
        and(
          inCategory(main),
          eq(categories.kind, kind),
          eq(transactions.categoryId, categories.id),
          isWithin(date, days),
          isWanted,
        ),
      )
  return unionAll(part("out", sql`${transactions.date}`), part("in", countedOn))
}

/** The same with what Home shows beside its figure. */
const homeReads = (database: Database) => {
  const { date, enteredAt, assumed, kind, itemId, amount } = transactions
  return [
    ...listReads(database),
    database
      .select()
      .from(transactions)
      .where(and(gte(enteredAt, sql.placeholder("began")), eq(assumed, false)))
      .orderBy(desc(enteredAt), desc(transactions.id))
      .limit(mostAdded),
    database
      .select({
        date,
        kind: sql<SpentSum["kind"]>`${kind}`,
        amount: sql<number>`sum(${amount})`,
      })
      .from(transactions)
      .where(
        and(
          between(date, sql.placeholder("from"), today),
          inArray(kind, ["out", "back"]),
          // The plus keeps SQLite from the index of items, where nearly every entry has none.
          sql`+${itemId} IS NULL`,
        ),
      )
      .groupBy(date, kind),
    database
      .select({ key: decisions.id, until: decisions.quietUntil, amount: decisions.amount })
      .from(decisions)
      .where(gt(decisions.quietUntil, sql.placeholder("putOffSince"))),
  ] as const
}

const withOld = <Row extends { id: string }>(rows: Row[], old: readonly Row[]): Row[] =>
  old.length === 0 ? rows : [...new Map([...rows, ...old].map((row) => [row.id, row])).values()]

function toStored([
  types,
  own,
  all,
  checks,
  sums,
  loanEntries,
  planned,
  spentToday,
  [row],
]: readonly [...Reads, ...unknown[]]): StoredLists {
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
    statements: own.flatMap(({ statements }) => statements),
    cardChecks: withOld(
      own.flatMap(({ checks: some }) => some),
      row.oldChecks,
    ),
    // One between two cards is found from both sides, and is one entry.
    cardEntries: [
      ...new Map(own.flatMap(({ entries }) => entries).map((one) => [one.id, one])).values(),
    ],
    usedIds: own.filter((one) => one.isUsed).map(({ account }) => account.id),
    items: planned.map(({ item }) => item),
    settlements: planned.flatMap(({ settlements: some }) => some),
    assumed: planned.flatMap(({ assumed }) => assumed),
    payments: row.payments,
    uses: planned.flatMap(({ uses }) => uses),
    spentToday,
    goals: row.goals.sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1)),
    goalSums: row.goalSums,
    goalsCorrected: row.goalsCorrected,
    goalsShort: row.goalsShort,
    usedGoalIds: row.usedGoalIds,
    words: all
      .flatMap(({ words }) => words)
      .toSorted((one, other) => one.updatedAt - other.updatedAt || (one.id < other.id ? -1 : 1)),
    settings: row.settings,
  }
}

/** The lists as far as a balance rests on them. The rest is empty. */
function toBalances(
  [types, own, looks, sums, planned, [settings]]: BatchResponse<ReturnType<typeof balanceReads>>,
  loanEntries: StoredEntry[],
): StoredLists {
  invariant(settings !== undefined, "a database without its first rows")
  const loanPayments = planned.map((item) => ({ item, settlements: [], assumed: [], uses: [] }))
  const noGoals = { goals: [], goalSums: [], goalsCorrected: [], goalsShort: [], usedGoalIds: [] }
  const known = { settings, ...nothingFound, ...noGoals, payments: [] }
  return toStored([types, own, [], looks, sums, loanEntries, loanPayments, [], [known]])
}

function toAsked(reads: Reads) {
  const [row] = reads[8]
  invariant(row !== undefined, "a database without its first rows")
  const {
    entry: [entry],
    pays: [settlement = null],
    oldBills,
    oldPayments,
    settled,
    paidBy,
  } = row
  const known: KnownEntry | null = entry === undefined ? null : { row: entry, settlement }
  const [about = null] = settled
  return {
    ...{ entry: known, settlement: about, paidBy: paidBy[0] ?? null },
    oldBills: oldBills.flatMap((statement) => {
      const payment = oldPayments.find(({ date }) => date === statement.dueDate)
      return payment === undefined ? [] : [{ statement, payment }]
    }),
  }
}

/** More than anybody buys in a few weeks, so that a wrong entry of thousands stays cheap. */
const mostBought = 500

/** Where a text is found in another one. No character of it means anything else. */
const has = (text: SQL | AnyColumn, part: string) => sql`instr(${text}, ${part}) > 0`

/** An entry as `isFound` of the rules finds it. A test holds the two together. */
function findsWord(
  database: Database,
  { key, typed, amount, isRefund }: SearchWord,
  byAmount: boolean,
) {
  const { note, categoryId, accountId, toAccountId, kind, amount: paise } = transactions
  const main = alias(categories, "main")
  const inCategories = database
    .select({ id: categories.id })
    .from(categories)
    .leftJoin(main, eq(main.id, categories.parentId))
    .where(or(has(categories.nameKey, key), has(main.nameKey, key)))
  const inAccounts = database
    .select({ id: accounts.id })
    .from(accounts)
    .where(has(accounts.nameKey, key))
  const digits = sql`(CAST(${paise} / 100 AS TEXT)
    || CASE WHEN ${paise} % 100 THEN printf('.%02d', ${paise} % 100) ELSE '' END)`
  return or(
    has(sql`lower(${note})`, key),
    has(note, typed),
    inArray(categoryId, inCategories),
    inArray(accountId, inAccounts),
    inArray(toAccountId, inAccounts),
    isRefund ? eq(kind, "back") : undefined,
    byAmount && amount !== null ? has(digits, amount) : undefined,
  )
}

const inKind = {
  all: [undefined],
  out: [eq(transactions.kind, "out")],
  in: [eq(transactions.kind, "in"), eq(transactions.kind, "back")],
  move: [eq(transactions.kind, "move")],
} as const
/** The parts that make up a filter. Each is in the order of the list by an index of its own. */
const partsOf = (show: EntryFilter): readonly (SQL | undefined)[] =>
  isKind(show)
    ? inKind[show]
    : [eq(transactions.accountId, show), eq(transactions.toAccountId, show)]
const isKind = (show: EntryFilter): show is keyof typeof inKind => show in inKind

const latestFirst = [desc(transactions.date), desc(transactions.enteredAt), desc(transactions.id)]

const isAfter = ({ date, enteredAt, id }: EntryPlace) =>
  sql`(${transactions.date}, ${transactions.enteredAt}, ${transactions.id}) < (${date}, ${enteredAt}, ${id})`

export function makeMoneyReader(database: Database): MoneyReader {
  const read = prepareBatch(database, listReads(database))
  const readHome = prepareBatch(database, homeReads(database))
  const entry = database
    .select({ row: transactions, due: settlements.date })
    .from(transactions)
    .leftJoin(settlements, eq(settlements.transactionId, transactions.id))
    .where(eq(transactions.id, entryId))
    .prepare()

  const readFacts = prepareBatch(database, [
    database.select().from(items).where(eq(items.isMainIncome, true)),
    database
      .select({
        trackingSince: settings.trackingSince,
        firstEntry: sql<DateKey | null>`(SELECT min(date) FROM ${transactions})`,
      })
      .from(settings),
  ])
  const readMonth = prepareBatch(database, monthReads(database))
  const readHistory = prepareBatch(database, historyReads(database))
  const readAccountPast = prepareBatch(database, accountPastReads(database))
  const readCategoryPast = prepareBatch(database, categoryPastReads(database))

  return {
    lists: async (today) => toStored(await read({ ...nothingAsked, today })),
    home: async (days) => {
      const rows = await readHome({ ...nothingAsked, ...days })
      const [, , , , , , , , , added, spent, putOff] = rows
      return { stored: toStored(rows), added, spent, putOff }
    },
    listsAndEntry: async (today, entryId, transfer) => {
      const rows = await read({ ...nothingAsked, ...askedFor(transfer), today, entryId })
      const { entry: found, oldBills } = toAsked(rows)
      return { stored: toStored(rows), entry: found, oldBills }
    },
    listsAndDate: async (today, { itemId, date: due }, entryId, transfer) => {
      const asked = { ...nothingAsked, ...askedFor(transfer) }
      const rows = await read({ ...asked, today, entryId, itemId, due })
      return { stored: toStored(rows), ...toAsked(rows) }
    },
    entry: async (entryId) => (await entry.get({ entryId })) ?? null,
    statementsAbout: (accountId) =>
      database
        .select()
        .from(cardStatements)
        .where(
          or(eq(cardStatements.accountId, accountId), eq(cardStatements.paidFromId, accountId)),
        ),
    billPaidBy: async ({ toAccountId, date }) => {
      const cardId = toAccountId ?? ""
      const [statement] = await database
        .select()
        .from(cardStatements)
        .where(and(eq(cardStatements.accountId, cardId), eq(cardStatements.dueDate, date)))
      if (statement === undefined) return null
      const days = between(transactions.date, statement.statementDate, endOfRow(statement))
      const [checks, transfers] = await database.batch([
        database.select().from(balanceChecks).where(eq(balanceChecks.accountId, cardId)),
        database
          .select()
          .from(transactions)
          .where(and(eq(transactions.toAccountId, cardId), days)),
      ])
      return { statement, checks, transfers }
    },
    lookBefore: async ({ id, accountId }, today) => {
      const [check] = await database
        .select()
        .from(balanceChecks)
        .where(and(eq(balanceChecks.accountId, accountId), ne(balanceChecks.id, id)))
        .orderBy(desc(balanceChecks.date), desc(balanceChecks.checkedAt))
        .limit(1)
      if (check === undefined) return null
      const look = { accountId, checkId: check.id }
      const [sums, loanEntries] = await prepareBatch(database, [
        unionAll(sumsOf(database, "accountId", look), sumsOf(database, "toAccountId", look)),
        union(
          loanEntriesOf(database, "accountId", look),
          loanEntriesOf(database, "toAccountId", look),
        ),
      ])({ today })
      return { check, sums, loanEntries }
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
    entriesFrom: async ({ show, words, byAmount, on, category, days, after, most }) => {
      const isNext = and(
        after === null ? undefined : isAfter(after),
        on === null ? undefined : eq(transactions.date, on),
      )
      // A page of one category, which has neither a filter nor a search.
      if (category !== null) {
        const all = ofCategory(database, category, days, isNext)
        return { entries: await all.orderBy(...latestFirst).limit(most), found: null }
      }
      const parts = partsOf(show)
      const isWanted = and(isNext, isWithin(countedOn, days))
      if (words.length === 0) {
        const [first, second] = parts.map((part) =>
          database.select().from(transactions).where(and(part, isWanted)),
        )
        invariant(first !== undefined, "a filter of nothing")
        // SQLite takes from two parts in turn, and reads no further in either than it needs.
        const all = second === undefined ? first : unionAll(first, second)
        return { entries: await all.orderBy(...latestFirst).limit(most), found: null }
      }
      // Words can be anywhere, so every entry is looked at, once. The sums come from the same look.
      const { kind, amount } = transactions
      const rows = await database
        .select({
          entry: transactions,
          entries: sql<number>`count(*) OVER ()`,
          spent: sql<number>`sum(CASE ${kind} WHEN 'out' THEN ${amount} WHEN 'back' THEN -${amount} ELSE 0 END) OVER ()`,
        })
        .from(transactions)
        .where(
          and(or(...parts), isWanted, ...words.map((one) => findsWord(database, one, byAmount))),
        )
        .orderBy(...latestFirst)
        .limit(most)
      const [{ entries, spent } = { entries: 0, spent: 0 }] = rows
      return { entries: rows.map(({ entry }) => entry), found: { entries, spent } }
    },
    monthFacts: async () => {
      const [mainIncome, [row]] = await readFacts({})
      invariant(row !== undefined, "a database without its first rows")
      return { mainIncome, ...row }
    },
    month: async ({ month, before, today }) => {
      const days = { from: month.start, to: month.end, today }
      const values = { ...days, spans: asSpans([month, before]) }
      const [sums, accounts, smaller, biggest] = await readMonth(values)
      return { sums, accounts, smaller, biggest }
    },
    history: async (months, today) => {
      const [first, second, last] = [months[0], months[1], months.at(-1)]
      invariant(
        first !== undefined && second !== undefined && last !== undefined,
        "a history of no months",
      )
      const rows = await readHistory({
        ...{ today, spans: asSpans(months), began: first.start, before: first.end },
        ...{ from: second.start, to: last.end },
      })
      const [types, own, looks, now, planned, row, sums, checks, sinceChecks, loanEntries] = rows
      return {
        stored: toBalances([types, own, looks, now, planned, row], loanEntries),
        ...{ sums, checks, sinceChecks, loanEntries },
      }
    },
    account: async ({ id: theOne, from, before, today }) => {
      const rows = await readAccountPast({ theOne, began: from, before, today })
      const [types, own, looks, now, planned, row, ...past] = rows
      const [sums, checks, sinceChecks, loanEntries, [count]] = past
      return {
        stored: toBalances([types, own, looks, now, planned, row], loanEntries),
        ...{ sums, checks, sinceChecks, loanEntries, entries: count?.entries ?? 0 },
      }
    },
    category: async ({ id: theOne, months, today }) => {
      const [first, last] = [months[0], months.at(-1)]
      invariant(first !== undefined && last !== undefined, "a category in no months")
      const span = { from: first.start, to: last.end, spans: asSpans(months) }
      const [[main], sums] = await readCategoryPast({ theOne, today, ...span })
      return { categoryId: main?.id ?? null, sums }
    },
    // Not the types, which can all be removed. "Other" always stays.
    hasLists: async () =>
      (await database.select({ id: categories.id }).from(categories).limit(1)).length > 0,
  }
}
