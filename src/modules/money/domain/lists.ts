import type { Paise } from "@/shared/money"
import type { OwnAccount, Person } from "./account"
import type { Obstacle } from "./closing"
import type { AccountColour } from "./colours"
import type { AccountType, Category, StoredWords } from "./stored"

/* The lists as every screen gets them. The order is the owner's. */

type Listed<Row> = Omit<Row, "updatedAt" | "nameKey" | "position">

export type ListedType = Listed<AccountType>
export interface ListedCategory extends Listed<Category> {
  /** How many entries, up to `manyUses`, and bills are in it, without those of its smaller ones. */
  uses: number
}

/** What a loan is paid with each month. */
export interface LoanPayment {
  amount: Paise
  paidFromId: string
}

export interface ListedAccount extends OwnAccount {
  version: number
  typeId: string
  colour: AccountColour
  /** A closed one is in no picker. */
  closed: boolean
  /** Of a card. Null when there is none, or nobody said. */
  limit: Paise | null
  /** Null for all but a loan that is still paid. */
  payment: LoanPayment | null
  /** Signed: what is owed is below zero. */
  balance: Paise
  /** One that was never used is deleted instead of closed. */
  used: boolean
  /** What has to be done before it can be closed. */
  stops: readonly Obstacle[]
}

export interface ListedPerson extends Person {
  version: number
  balance: Paise
}

export type LearnedWords = Pick<StoredWords, "kind" | "words" | "categoryId">

export interface MoneyLists {
  accounts: readonly ListedAccount[]
  types: readonly ListedType[]
  categories: readonly ListedCategory[]
  people: readonly ListedPerson[]
  /** What notes stand for that were saved under another category than the app had picked. */
  words: readonly LearnedWords[]
  /** What an expense is paid with unless told otherwise. Null until there is an account for it. */
  payAccountId: string | null
  incomeAccountId: string | null
  /** For everything that is spent in a month. Null for none. */
  monthlyBudget: Paise | null
}
