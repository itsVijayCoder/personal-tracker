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
  loan: LoanTerms | null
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
