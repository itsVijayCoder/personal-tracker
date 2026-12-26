import type { DateKey } from "@/shared/date"
import { type BehaviourId, behaviourOf } from "./behaviours"

interface Named {
  id: string
  name: string
}

/** When a card makes its bill, when that is due, and who usually pays. Days run from 1 to 28. */
export interface CardTerms {
  statementDay: number
  dueDay: number
  paidFromId: string
}

/** What a loan costs and when its month turns. The payment itself is an item that repeats. */
export interface LoanTerms {
  /** The yearly rate in hundredths of a percent. Null when it is not known. */
  rateBps: number | null
  paymentDay: number
}
interface TermsInTime extends LoanTerms {
  /** The first day on which interest is added by these terms. Null for as long as is known. */
  since: DateKey | null
}
/** What a loan costs now, and what it did before. Interest that was added stays as it was. */
export interface Loan extends TermsInTime {
  /** One after the other, each up to its last day. */
  earlier: readonly (TermsInTime & { until: DateKey })[]
}

export interface OwnAccount extends Named {
  holder: "me"
  behaviour: BehaviourId
  /** Notes and coins: what arrives here was withdrawn. */
  cash: boolean
  /** Not switched off for safe to spend. It says nothing for an account that can never count. */
  counts: boolean
  /** Null for all but a card. */
  card: CardTerms | null
  /** Null for all but a loan. */
  loan: Loan | null
}
export type CardAccount = OwnAccount & { card: CardTerms }

/** Somebody who owes you, above zero, or whom you owe, below. */
export interface Person extends Named {
  holder: "person"
}

/** Whatever money can leave or reach. */
export type Account = OwnAccount | Person

/** Whether what an account holds is part of safe to spend. */
export const isCounted = (account: Account): boolean =>
  account.holder === "me" && account.counts && behaviourOf(account.behaviour).mayCount
