export type BehaviourId = "spend" | "aside" | "card" | "loan"

/** What an account has beyond its name, type, colour, place in the list and opening amount. */
export type AccountField =
  | "counts"
  | "statementDay"
  | "dueDay"
  | "billed"
  | "limit"
  | "rateBps"
  | "payment"
  | "paymentDay"
  | "paidFromId"

/** All that tells one sort of account from another. Other code asks this and never compares the id. */
export interface Behaviour {
  id: BehaviourId
  /** What a person calls it. */
  title: string
  /** What it means for safe to spend, in a few words. */
  result: string
  /** A name for one, where a new one is asked for its name. */
  example: string
  /** Shown as "owed", without a minus. */
  owes: boolean
  /** Interest is added over time, so what it holds depends on the day of each entry. */
  addsInterest: boolean
  /** May be part of safe to spend. */
  mayCount: boolean
  /** What the form and its schema ask for. */
  fields: readonly AccountField[]
  /** Whether a used account can change to a type with this behaviour. */
  canBecome: (next: BehaviourId) => boolean
  /** Whether the opening amount is what you have or what you owe. */
  opening: "have" | "owe"
  /** What money that reaches it is called, if that says more than its name. */
  paymentName: ((account: string) => string) | null
  /** What it means that money was moved there. `left` is what is still owed on it. */
  whenReached: (left: string) => string
  /** Money that leaves it is called after it, not after where it goes. */
  namedAsSource: boolean
  /** The transfer to one that is made often: what is owed on it, or something put by. */
  shortcut: "pay" | "save" | null
  /** Which total of a month its changes belong to, if any. */
  monthFlow: "saved" | "toLoans" | null
}
