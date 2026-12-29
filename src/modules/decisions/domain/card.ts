import type * as z from "zod"
import type { Home, Item } from "@/modules/timeline/domain"
import type { Area } from "@/shared/area"
import type { Contract } from "@/shared/contract"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"

/** What the cards are found in. An area whose cards need more adds it to Home. */
type Facts = Pick<Home, "snapshot" | "putOff">

/** Something that is stored at once, by the contract of any module, with the words that say so. */
export interface Act {
  contract: Contract<z.ZodType, { changeId: string | null }>
  input: unknown
  said: string
}

export const act = <I extends z.ZodType>(
  contract: Contract<I, { changeId: string | null }>,
  input: z.input<I>,
  said: string,
): Act => ({ contract, input, said })

/** What a sheet asks before anything is stored, by the sheet that does. */
export type Opening =
  /** `date` and `amount` are filled in. */
  | { sheet: "settle"; item: Item; due: DateKey; date: DateKey; amount: Paise }
  | { sheet: "pay-bill"; cardId: string; paidFromId: string; statementDate: DateKey }
  | { sheet: "statement"; cardId: string; statementDate: DateKey; amount: Paise }

export type Choice = { label: string } & ({ does: Act } | { opens: Opening })

/** One question with two answers. */
export interface DecisionCard {
  /** Names the question. With its date in it, an answer never hides a later question. */
  key: string
  area: Area
  /** The earliest comes first. */
  due: DateKey
  title: string
  text: string
  /** The white button, and a swipe to the right. */
  yes: Choice
  /** The dark button, and a swipe to the left. */
  no: Choice
}

/** Finds the cards of one kind. Each kind is one of these, listed in `rules`. */
export interface DecisionRule {
  area: Area
  find: (
    facts: Facts,
    about: {
      today: DateKey
      /** An amount in the words of the person, or hidden. */
      write: (amount: Paise) => string
    },
  ) => readonly Omit<DecisionCard, "area">[]
}
