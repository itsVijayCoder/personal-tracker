import type * as z from "zod"
import type { Home, Item } from "@/modules/timeline/domain"
import type { Area } from "@/shared/area"
import type { Contract } from "@/shared/contract"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { decisionContracts, type PutOffInput } from "./contracts"

/** What the cards are found in. An area whose cards need more adds it to Home. */
export type Facts = Pick<Home, "snapshot" | "putOff">

/** Something that is stored at once, by the contract of any module, with the words that say so. */
export interface Act {
  contract: Contract<z.ZodType, { changeId: string | null }>
  input: unknown
  said: string
  /** The keys of the cards that it makes quiet. The one that was answered goes in any case. */
  quiets?: readonly string[]
  /** A page outside the app on which somebody has to go on. */
  link?: { label: string; href: string }
}

export const act = <I extends z.ZodType>(
  contract: Contract<I, { changeId: string | null }>,
  input: z.input<I>,
  said: string,
): Act => ({ contract, input, said })

/** An answer that stores nothing but that some cards are quiet. */
export const quietly = (cards: PutOffInput["cards"], said: string): Act => ({
  ...act(decisionContracts.putOff, { cards }, said),
  quiets: cards.map(({ key }) => key),
})

/** What a sheet asks before anything is stored, by the sheet that does. */
export type Opening =
  /** `date` and `amount` are filled in. */
  | { sheet: "settle"; item: Item; due: DateKey; date: DateKey; amount: Paise }
  /** What is left of something that was planned to pay somebody back. */
  | { sheet: "pay-back"; item: Item; date: DateKey }
  | { sheet: "pay-bill"; cardId: string; paidFromId: string; statementDate: DateKey }
  | { sheet: "statement"; cardId: string; statementDate: DateKey; amount: Paise }
  /** The Add screen with a transfer filled in. */
  | { sheet: "move"; fromId: string; toId: string; amount: Paise }
  /** Not a sheet: a day of the horizon. */
  | { sheet: "day"; date: DateKey }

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

/** A card as its rule finds it. */
export interface FoundCard extends Omit<DecisionCard, "area"> {
  /**
   * What is missing, and by how much more it has to grow to be asked again once somebody said "Got
   * it" to an amount.
   */
  missing?: { amount: Paise; step: Paise }
  /** It is not asked while a card is, the key of which begins like this. */
  unless?: string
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
  ) => readonly FoundCard[]
}
