import { type SQL, sql } from "drizzle-orm"
import {
  type AnySQLiteColumn,
  check,
  foreignKey,
  index,
  integer,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/sqlite-core"
import type {
  AccountType,
  Category,
  StoredAccount,
  StoredEntry,
  StoredGoal,
} from "@/modules/money/domain"
import type { StoredItem, StoredSettlement } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import { storedColumns } from "./columns"

/** What a row of a list has. `nameKey` is the name as it is compared, see `nameKey` in money. */
const listColumns = {
  ...storedColumns,
  name: text().notNull(),
  nameKey: text("name_key").notNull(),
  position: integer().notNull(),
}
const flag = (name: string) => integer(name, { mode: "boolean" }).notNull()
const date = (name: string) => text(name).$type<DateKey>()

/** Every month has these days. */
const isDay = (day: AnySQLiteColumn): SQL => sql`${day} BETWEEN 1 AND 28`

export const accountTypes = sqliteTable(
  "account_types",
  {
    ...listColumns,
    icon: text().$type<AccountType["icon"]>().notNull(),
    behaviour: text().$type<AccountType["behaviour"]>().notNull(),
    cash: flag("cash"),
  },
  (table) => [
    // For the accounts, which point to a type together with what it does.
    unique("account_types_works_as").on(table.id, table.behaviour),
    uniqueIndex("account_types_name").on(table.nameKey),
    check("account_types_behaviour", sql`${table.behaviour} IN ('spend', 'aside', 'card', 'loan')`),
  ],
)

/** A person is an account too, so that a transfer can point at either. No screen says so. */
export const accounts = sqliteTable(
  "accounts",
  {
    ...listColumns,
    holder: text().$type<StoredAccount["holder"]>().notNull(),
    typeId: text("type_id"),
    behaviour: text().$type<NonNullable<StoredAccount["behaviour"]>>(),
    colour: text().$type<StoredAccount["colour"]>().notNull(),
    counts: flag("counts"),
    closedAt: integer("closed_at"),
    statementDay: integer("statement_day"),
    dueDay: integer("due_day"),
    limit: integer("credit_limit"),
    paidFromId: text("paid_from_id").references((): AnySQLiteColumn => accounts.id),
  },
  (table) => [
    // So a type that is used keeps its behaviour, for Undo as well.
    foreignKey({
      name: "accounts_work_as_type",
      columns: [table.typeId, table.behaviour],
      foreignColumns: [accountTypes.id, accountTypes.behaviour],
    }),
    uniqueIndex("accounts_open_name")
      .on(table.holder, table.nameKey)
      .where(sql`${table.closedAt} IS NULL`),
    index("accounts_type").on(table.typeId),
    index("accounts_paid_from").on(table.paidFromId),
    check("accounts_holder", sql`${table.holder} IN ('me', 'person')`),
    check(
      "accounts_type",
      sql`(${table.holder} = 'me') = (${table.typeId} IS NOT NULL) AND (${table.typeId} IS NULL) = (${table.behaviour} IS NULL)`,
    ),
    // A card has all three or it is no card.
    check(
      "accounts_card",
      sql`(${table.statementDay} IS NULL) = (${table.paidFromId} IS NULL) AND (${table.dueDay} IS NULL) = (${table.paidFromId} IS NULL)`,
    ),
    check("accounts_days", sql`${isDay(table.statementDay)} AND ${isDay(table.dueDay)}`),
    check("accounts_limit", sql`${table.limit} > 0`),
    check("accounts_payer", sql`${table.paidFromId} <> ${table.id}`),
  ],
)

export const categories = sqliteTable(
  "categories",
  {
    ...listColumns,
    kind: text().$type<Category["kind"]>().notNull(),
    parentId: text("parent_id").references((): AnySQLiteColumn => categories.id),
    icon: text().$type<NonNullable<Category["icon"]>>(),
    hidden: flag("hidden"),
    /** Only a main one for expenses has one. A check would build the table anew, see `0002`. */
    budget: integer(),
    starter: text().$type<NonNullable<Category["starter"]>>().unique(),
  },
  (table) => [
    // Two, because SQLite takes one empty parent for another one than the next.
    uniqueIndex("categories_main_name")
      .on(table.kind, table.nameKey)
      .where(sql`${table.hidden} = 0 AND ${table.parentId} IS NULL`),
    uniqueIndex("categories_smaller_name")
      .on(table.parentId, table.nameKey)
      .where(sql`${table.hidden} = 0 AND ${table.parentId} IS NOT NULL`),
    index("categories_parent").on(table.parentId),
    check("categories_kind", sql`${table.kind} IN ('out', 'in')`),
    check("categories_icon", sql`(${table.parentId} IS NULL) = (${table.icon} IS NOT NULL)`),
    check("categories_parent_other", sql`${table.parentId} <> ${table.id}`),
  ],
)

/** Words of a note that a correction has taught. Rows of their own, so that Undo of one entry takes
 * back what it taught and nothing else. */
export const categoryWords = sqliteTable(
  "category_words",
  {
    ...storedColumns,
    kind: text().$type<Category["kind"]>().notNull(),
    words: text().notNull(),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id),
  },
  (table) => [
    uniqueIndex("category_words_once").on(table.kind, table.words),
    index("category_words_category").on(table.categoryId),
    check("category_words_kind", sql`${table.kind} IN ('out', 'in')`),
  ],
)

/** The real figure of an account, signed: what is owed is below zero. */
export const balanceChecks = sqliteTable(
  "balance_checks",
  {
    ...storedColumns,
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id),
    amount: integer().notNull(),
    date: date("date").notNull(),
    checkedAt: integer("checked_at").notNull(),
    gap: integer().notNull(),
    ofStatement: flag("of_statement"),
  },
  (table) => [index("balance_checks_latest").on(table.accountId, table.date, table.checkedAt)],
)

/** Something that is saved for. What it holds is worked out, never stored. */
export const goals = sqliteTable(
  "goals",
  {
    ...listColumns,
    target: integer().notNull(),
    monthly: integer(),
    opening: integer().notNull(),
    status: text().$type<StoredGoal["status"]>().notNull(),
  },
  (table) => [
    uniqueIndex("goals_active_name")
      .on(table.nameKey)
      .where(sql`${table.status} = 'active'`),
    check("goals_status", sql`${table.status} IN ('active', 'ended')`),
    check("goals_target", sql`${table.target} > 0`),
    check("goals_monthly", sql`${table.monthly} > 0`),
    check("goals_opening", sql`${table.opening} >= 0`),
  ],
)

/** What changes what a goal holds, and is no entry. */
export const goalCorrections = sqliteTable(
  "goal_corrections",
  {
    ...storedColumns,
    goalId: text("goal_id")
      .notNull()
      .references(() => goals.id),
    amount: integer().notNull(),
    date: date("date").notNull(),
    balanceCheckId: text("balance_check_id").references(() => balanceChecks.id),
    keeps: flag("keeps"),
    /** No reference, as what is given back for an entry that is deleted stays with its id. */
    transactionId: text("transaction_id"),
  },
  (table) => [
    index("goal_corrections_goal").on(table.goalId),
    // Without it, deleting a check would look at every correction there is.
    index("goal_corrections_check")
      .on(table.balanceCheckId)
      .where(sql`${table.balanceCheckId} IS NOT NULL`),
    check("goal_corrections_amount", sql`${table.amount} <> 0`),
  ],
)

export const items = sqliteTable(
  "items",
  {
    ...storedColumns,
    seriesId: text("series_id").notNull(),
    entryKind: text("entry_kind").$type<StoredItem["entryKind"]>().notNull(),
    label: text().$type<StoredItem["label"]>().notNull(),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id),
    toAccountId: text("to_account_id").references(() => accounts.id),
    name: text().notNull(),
    amount: integer().notNull(),
    categoryId: text("category_id").references(() => categories.id),
    rule: text({ mode: "json" }).$type<StoredItem["rule"]>().notNull(),
    startsOn: date("starts_on").notNull(),
    endsOn: date("ends_on"),
    isMainIncome: flag("is_main_income"),
    trialEnds: date("trial_ends"),
    tracksUse: flag("tracks_use"),
    cancelUrl: text("cancel_url"),
    rateBps: integer("rate_bps"),
    since: integer("since"),
    goalId: text("goal_id").references(() => goals.id),
    status: text().$type<StoredItem["status"]>().notNull(),
    clientId: text("client_id").unique(),
  },
  (table) => [
    index("items_status").on(table.status),
    index("items_account").on(table.accountId),
    index("items_to_account").on(table.toAccountId),
    index("items_category").on(table.categoryId),
    index("items_goal")
      .on(table.goalId)
      .where(sql`${table.goalId} IS NOT NULL`),
    check("items_kind", sql`${table.entryKind} IN ('out', 'in', 'move')`),
    check("items_label", sql`${table.label} IN ('bill', 'subscription', 'income', 'loan', 'move')`),
    check("items_status", sql`${table.status} IN ('active', 'ended')`),
    check("items_amount", sql`${table.amount} > 0`),
    check(
      "items_rate",
      sql`${table.rateBps} IS NULL OR (${table.rateBps} >= 0 AND ${table.label} = 'loan')`,
    ),
    check("items_move", sql`(${table.entryKind} = 'move') = (${table.toAccountId} IS NOT NULL)`),
    check("items_two_accounts", sql`${table.toAccountId} <> ${table.accountId}`),
    check("items_rule", sql`json_type(${table.rule}) = 'object'`),
  ],
)

/** Every entry. `effect` says what it does to an account. */
export const transactions = sqliteTable(
  "transactions",
  {
    ...storedColumns,
    kind: text().$type<StoredEntry["kind"]>().notNull(),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id),
    toAccountId: text("to_account_id").references(() => accounts.id),
    amount: integer().notNull(),
    date: date("date").notNull(),
    enteredAt: integer("entered_at").notNull(),
    note: text().notNull(),
    categoryId: text("category_id").references(() => categories.id),
    itemId: text("item_id").references(() => items.id),
    goalId: text("goal_id").references(() => goals.id),
    assumed: flag("assumed"),
    beforeCheck: flag("before_check"),
    toBeforeCheck: flag("to_before_check"),
    nextBill: flag("next_bill"),
    notForBill: flag("not_for_bill").default(false),
    personSince: integer("person_since"),
    clientId: text("client_id").unique(),
  },
  (table) => [
    // Each in the order of the list of entries, so that a page of it reads that page only.
    index("transactions_date").on(table.date, table.enteredAt, table.id),
    index("transactions_entered").on(table.enteredAt, table.id),
    index("transactions_kind").on(table.kind, table.date, table.enteredAt, table.id),
    index("transactions_account").on(table.accountId, table.date, table.enteredAt, table.id),
    index("transactions_to_account").on(table.toAccountId, table.date, table.enteredAt, table.id),
    index("transactions_category").on(table.categoryId, table.date),
    // Without it, deleting an item would look at every entry there is.
    index("transactions_item").on(table.itemId),
    // All that is added up for a goal, so that no entry is read for it.
    index("transactions_goal")
      .on(table.goalId, table.kind, table.accountId, table.toAccountId, table.date, table.amount)
      .where(sql`${table.goalId} IS NOT NULL`),
    // The few that were stored since the oldest plan with a person.
    index("transactions_person")
      .on(table.personSince)
      .where(sql`${table.personSince} IS NOT NULL`),
    check("transactions_kind", sql`${table.kind} IN ('out', 'in', 'back', 'move')`),
    check("transactions_amount", sql`${table.amount} > 0`),
    check("transactions_move", sql`(${table.kind} = 'move') = (${table.toAccountId} IS NOT NULL)`),
    check("transactions_two_accounts", sql`${table.toAccountId} <> ${table.accountId}`),
  ],
)

/** What became of a date of an item. Without a row the date is open. */
export const settlements = sqliteTable(
  "settlements",
  {
    ...storedColumns,
    itemId: text("item_id")
      .notNull()
      .references(() => items.id),
    date: date("date").notNull(),
    result: text().$type<StoredSettlement["result"]>().notNull(),
    transactionId: text("transaction_id").references(() => transactions.id),
    pastSettled: flag("past_settled"),
  },
  (table) => [
    uniqueIndex("settlements_date").on(table.itemId, table.date),
    // An entry pays one date. It cannot go while a date says that it was paid by it.
    uniqueIndex("settlements_transaction").on(table.transactionId),
    // Both lead to the few rows that matter among those of many years.
    index("settlements_past")
      .on(table.itemId, table.date)
      .where(sql`${table.pastSettled} = 1`),
    index("settlements_reopened")
      .on(table.itemId, table.date)
      .where(sql`${table.result} = 'reopened'`),
    check("settlements_result", sql`${table.result} IN ('paid', 'skipped', 'reopened')`),
    check(
      "settlements_paid",
      sql`(${table.result} = 'paid') = (${table.transactionId} IS NOT NULL)`,
    ),
  ],
)

/** How often a subscription was used in a week, by its Monday. */
export const usage = sqliteTable(
  "usage",
  {
    ...storedColumns,
    itemId: text("item_id")
      .notNull()
      .references(() => items.id),
    weekOf: date("week_of").notNull(),
    count: integer().notNull(),
  },
  (table) => [
    uniqueIndex("usage_week").on(table.itemId, table.weekOf),
    check("usage_count", sql`${table.count} >= 0`),
  ],
)

/**
 * What must not move any more of a bill of a card. `amount` is what was owed, so above zero. It ends
 * on another day than its terms say, or another account paid it, once those have changed since.
 */
export const cardStatements = sqliteTable(
  "card_statements",
  {
    ...storedColumns,
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id),
    statementDate: date("statement_date").notNull(),
    dueDate: date("due_date").notNull(),
    endsOn: date("ends_on"),
    paidFromId: text("paid_from_id").references(() => accounts.id),
    amount: integer().notNull(),
    confirmed: flag("confirmed"),
    reopened: flag("reopened"),
    transactionId: text("transaction_id").references(() => transactions.id),
  },
  (table) => [
    uniqueIndex("card_statements_day").on(table.accountId, table.statementDate),
    index("card_statements_transaction").on(table.transactionId),
    index("card_statements_paid_from")
      .on(table.paidFromId)
      .where(sql`${table.paidFromId} IS NOT NULL`),
  ],
)
