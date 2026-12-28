import type { EntryKind, EntryLine } from "@/modules/money/domain"
import type { Area } from "@/shared/area"
import { addDays, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { MoneySnapshot } from "./snapshot"

/** Something that was typed today, whatever day it is about. */
export interface AddedRow {
  id: string
  area: Area
  title: string
  tone: EntryLine["tone"]
  amount: Paise
}

/** What each area says of itself in its tile. */
export interface Glance {
  /** Everyday spending of the last days, less what came back. Today is the last one. */
  money: { days: readonly Paise[] }
}

/** Everything that Home shows, from one moment. Its figure is worked out from the snapshot. */
export interface Home {
  snapshot: MoneySnapshot
  /** The latest first. */
  addedToday: readonly AddedRow[]
  glance: Glance
}

/** How many days the chart in a tile has. */
export const glanceDays = 7

/** No more of what was added today comes at once, as a file can bring thousands. */
export const mostAdded = 50

/** What was spent on a day, or came back, without what settled a bill. */
export interface SpentSum {
  date: DateKey
  kind: Extract<EntryKind, "out" | "back">
  amount: Paise
}

export const spentByDay = (sums: readonly SpentSum[], today: DateKey): Paise[] =>
  Array.from({ length: glanceDays }, (_, day) => {
    const date = addDays(today, day - glanceDays + 1)
    return sums
      .filter((one) => one.date === date)
      .reduce((spent, { kind, amount }) => spent + (kind === "out" ? amount : -amount), 0)
  })
