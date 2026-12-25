import type { BehaviourId } from "./behaviours"

interface Named {
  id: string
  name: string
}

export interface OwnAccount extends Named {
  holder: "me"
  behaviour: BehaviourId
  /** Notes and coins: what arrives here was withdrawn. */
  cash: boolean
}

/** Somebody who owes you, above zero, or whom you owe, below. */
export interface Person extends Named {
  holder: "person"
}

/** Whatever money can leave or reach. */
export type Account = OwnAccount | Person
