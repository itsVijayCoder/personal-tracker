import type { StoredSettings } from "@/modules/settings/domain"
import type {
  PutOff,
  SpentSum,
  StoredItem,
  StoredSettlement,
  StoredUse,
} from "@/modules/timeline/domain"
import type { Committer } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type {
  AccountType,
  Category,
  EntryFilter,
  EntryPlace,
  EntrySum,
  GoalSum,
  ShortOfGoal,
  MonthEntry,
  OftenBought,
  Span,
  SearchWord,
  StoredAccount,
  StoredCheck,
  StoredCorrection,
  StoredEntry,
  StoredGoal,
  StoredStatement,
  StoredWords,
} from "../domain"

/** Every row behind the lists, from one moment. The lists are in the order of their owner. */
export interface StoredLists {
  types: AccountType[]
  /** Of your own and of people, closed ones too. */
  accounts: StoredAccount[]
  categories: Category[]
  /** The last one of each account. */
  checks: StoredCheck[]
  /** What is stored of the last bills of each card. */
  statements: StoredStatement[]
  /** Of cards, back to before the oldest of these bills. */
  cardChecks: StoredCheck[]
  /** Of cards since then, up to today. */
  cardEntries: StoredEntry[]
  /** What came after the last check of each account, up to today. Not of loans. */
  sums: EntrySum[]
  /** The entries of loans since the day of their last check, up to today, one by one. */
  loanEntries: StoredEntry[]
  /** How many entries are in each category that has any. The count stops at `manyUses`. */
  entryUses: { categoryId: string; entries: number }[]
  /** The accounts that have more behind them than what they were made with. */
  usedIds: string[]
  /** Active and ended, the latest first. */
  items: StoredItem[]
  /** What became of their dates, as far back as it matters: `settledState`. */
  settlements: StoredSettlement[]
  /** The payments that the app took for made, for the dates of items since `settledDays`. */
  assumed: StoredEntry[]
  /**
   * The entries that move what is open with somebody, up to today: all that were stored since the
   * oldest plan that goes on, or that another one began before when it ended. None without a plan.
   */
  payments: StoredEntry[]
  /** The last weeks of each item in which its use was counted. */
  uses: StoredUse[]
  /** The expenses of today that paid no item. */
  spentToday: StoredEntry[]
  /** Active and ended, in the order in which they were added. */
  goals: StoredGoal[]
  /** What their entries come to, up to today. */
  goalSums: GoalSum[]
  /** What the corrections of each come to. */
  goalsCorrected: { goalId: string; amount: Paise }[]
  /** Those of them that an entry took more out of than they held. */
  goalsShort: ShortOfGoal[]
  /** The goals that an entry, an item or a correction points to. */
  usedGoalIds: string[]
  /** What corrections have taught, the oldest first. */
  words: StoredWords[]
  settings: StoredSettings
}

interface EntriesAsked {
  show: EntryFilter
  /** None finds everything. */
  words: readonly SearchWord[]
  byAmount: boolean
  /** One day only, or null for all of them. */
  on: DateKey | null
  /** One category with those inside it, or null for all of them. */
  category: string | null
  /** The days on which they count, which for a salary is when it was due. Null for all of them. */
  days: { from: DateKey; to: DateKey; today: DateKey } | null
  after: EntryPlace | null
  most: number
}
interface EntriesFound {
  entries: StoredEntry[]
  /** Everything there is from that place on, added up. Null without words, as nobody counted it. */
  found: { entries: number; spent: Paise } | null
}

/** An entry with everything that says it was paid by it. */
export interface KnownEntry {
  row: StoredEntry
  settlement: StoredSettlement | null
}

/** A transfer to a card that somebody types, or null for any other entry. */
export type ToCard = Pick<StoredEntry, "toAccountId" | "date"> | null

/** A bill of a card that was taken as paid, however old, with what tells its days. */
export interface OldBill {
  statement: StoredStatement
  payment: StoredEntry
}

/** A bill with the checks of its card, and every transfer to it on its days, whatever each pays. */
export interface PaidBill {
  statement: StoredStatement
  checks: readonly StoredCheck[]
  transfers: readonly StoredEntry[]
}

/** The days that Home looks back on, with the moment at which today began. */
interface HomeDays {
  today: DateKey
  from: DateKey
  began: number
  /** What was put off until this day or before is left out. */
  putOffSince: DateKey
}

/** The lists with what Home shows beside its figure, from one moment. */
export interface StoredHome {
  stored: StoredLists
  /** Typed since today began, the latest first, up to `mostAdded`. Nothing that was assumed. */
  added: StoredEntry[]
  /** Everyday spending of these days, by day and kind. */
  spent: SpentSum[]
  /**
   * The cards that somebody made quiet, also those that ask again. They are read here, as Home comes
   * in one batch.
   */
  putOff: PutOff[]
}

/** What has to be known before anybody can say when a month starts. */
interface MonthFacts {
  /** The items that ever were the main income. */
  mainIncome: StoredItem[]
  trackingSince: DateKey | null
  /** The day of the oldest entry. */
  firstEntry: DateKey | null
}

/** Entries of one kind between the same accounts, added up. */
type SumOf<Which> = Which & Pick<EntrySum, "kind" | "accountId" | "toAccountId" | "amount">

/** What a month rests on, up to today. */
interface StoredMonth {
  /** By day. Those of the month before are all on its first day. */
  sums: MonthEntry[]
  accounts: Pick<StoredAccount, "id" | "holder" | "behaviour">[]
  /** The categories inside others. */
  smaller: Pick<Category, "id" | "parentId">[]
  /** The largest expenses of the month. */
  biggest: StoredEntry[]
}

/** What the last months rest on, from one moment and up to today. */
export interface StoredHistory {
  /** The lists as far as a balance rests on them: without categories, words and dates of items. */
  stored: StoredLists
  /**
   * By the place of the month they are in, or null for a salary from outside that was due in one
   * of them. `due` is the day a salary was due.
   */
  sums: SumOf<{ place: number | null; due: DateKey | null }>[]
  /** Since the first month began, and of each account the last ones before that. */
  checks: StoredCheck[]
  /** What came after a check, up to the end of its month: at least for the last one of a month and
   * for that of the first day with any. Not of loans. */
  sinceChecks: SumOf<{ checkId: string }>[]
  /** The entries of loans that the first month and all after it rest on. */
  loanEntries: StoredEntry[]
}

/** What the days of one account rest on, up to today. */
interface StoredAccountPast extends Pick<StoredHistory, "stored" | "checks" | "loanEntries"> {
  /** By day, since the first month began. Not of a loan. */
  sums: SumOf<{ date: DateKey }>[]
  /** What came after a check, up to the end of its day. Not of a loan. */
  sinceChecks: StoredHistory["sinceChecks"]
  /** How many it has in all. The count stops at `manyEntries`. */
  entries: number
}

/** What a category came to, by month, kind, part and item. */
interface StoredCategoryPast {
  /** The main category, or null when it is not there. */
  categoryId: string | null
  /** `place` and `due` as in a history. */
  sums: {
    place: number | null
    due: DateKey | null
    kind: StoredEntry["kind"]
    categoryId: string
    itemId: string | null
    amount: Paise
    entries: number
  }[]
}

export interface MoneyReader {
  lists: (today: DateKey) => Promise<StoredLists>
  home: (days: HomeDays) => Promise<StoredHome>
  /**
   * The same, with one entry from the same moment. Null when it is not there. And the stored bills
   * that were taken as paid, of the last two from before a transfer. `oldBillOf` says which it is.
   * Their real statements are among the checks of the cards.
   */
  listsAndEntry: (
    today: DateKey,
    entryId: string,
    transfer: ToCard,
  ) => Promise<{ stored: StoredLists; entry: KnownEntry | null; oldBills: readonly OldBill[] }>
  /**
   * The same, with what is known of one date of an item, however long ago, and maybe an entry.
   * Without a transfer, the old bills are those before the day itself.
   */
  listsAndDate: (
    today: DateKey,
    date: Pick<StoredSettlement, "itemId" | "date">,
    entryId: string | null,
    transfer: ToCard,
  ) => Promise<{
    stored: StoredLists
    entry: KnownEntry | null
    settlement: StoredSettlement | null
    /** The entry that paid it. */
    paidBy: StoredEntry | null
    oldBills: readonly OldBill[]
  }>
  /** One entry, with the date of its item that it paid. */
  entry: (id: string) => Promise<{ row: StoredEntry; due: DateKey | null } | null>
  /** Every bill that is stored of a card, and those that an account paid or was to pay. */
  statementsAbout: (accountId: string) => Promise<StoredStatement[]>
  /** The bill that an assumed payment was for, however old, with what went to its card since. */
  billPaidBy: (assumed: StoredEntry) => Promise<PaidBill | null>
  /** The look at an account before this one, with what came after it. Null when it was the first. */
  lookBefore: (
    check: Pick<StoredCheck, "id" | "accountId">,
    today: DateKey,
  ) => Promise<(Pick<StoredLists, "sums" | "loanEntries"> & { check: StoredCheck }) | null>
  /** Which entries are in some categories. There can be thousands. */
  entriesIn: (categoryIds: readonly string[]) => Promise<{ id: string; categoryId: string }[]>
  /** Expenses that a category still offers and one of your accounts paid, the newest first. */
  boughtSince: (from: DateKey, today: DateKey) => Promise<OftenBought[]>
  /** The start of the list of entries, or what follows on a place in it, the latest first. */
  entriesFrom: (asked: EntriesAsked) => Promise<EntriesFound>
  monthFacts: () => Promise<MonthFacts>
  /** The month, and the days before it to compare with. */
  month: (spans: { month: Span; before: Span; today: DateKey }) => Promise<StoredMonth>
  /** The oldest month first. The end of the first one is all that is wanted of it. */
  history: (months: readonly Span[], today: DateKey) => Promise<StoredHistory>
  /** `from` is the first day of the first month, and `before` its last one, which is shown. */
  account: (about: {
    id: string
    from: DateKey
    before: DateKey
    today: DateKey
  }) => Promise<StoredAccountPast>
  category: (about: {
    id: string
    months: readonly Span[]
    today: DateKey
  }) => Promise<StoredCategoryPast>
  /** Whether the lists to start with were written, or anything else is there. */
  hasLists: () => Promise<boolean>
}

export interface MoneyRows {
  accountTypes: AccountType
  accounts: StoredAccount
  categories: Category
  categoryWords: StoredWords
  balanceChecks: StoredCheck
  cardStatements: StoredStatement
  items: StoredItem
  transactions: StoredEntry
  settlements: StoredSettlement
  goals: StoredGoal
  goalCorrections: StoredCorrection
  usage: StoredUse
  settings: StoredSettings
}

export interface MoneyPorts {
  money: Pick<MoneyReader, "lists">
  commit: Committer<MoneyRows>
}
