import type { BehaviourId } from "./behaviours"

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

export interface OwnAccount extends Named {
  holder: "me"
  behaviour: BehaviourId
  /** Notes and coins: what arrives here was withdrawn. */
  cash: boolean
  /** Null for all but a card. */
  card: CardTerms | null
}
export type CardAccount = OwnAccount & { card: CardTerms }

/** Somebody who owes you, above zero, or whom you owe, below. */
export interface Person extends Named {
  holder: "person"
}

/** Whatever money can leave or reach. */
export type Account = OwnAccount | Person
