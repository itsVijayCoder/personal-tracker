import { type Entry, type EntryKind, type EntryLine, spentIn } from "@/modules/money/domain"
import type { Area } from "@/shared/area"
import { addDays, type DateKey, daysBetween } from "@/shared/date"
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

/** A question that somebody will answer later, by the key of its card. */
export interface PutOff {
  key: string
  /** The day on which it asks again. */
  until: DateKey
  /** What it said was missing. Null for a card that says no such thing. */
  amount: Paise | null
}

/** Everything that Home shows, from one moment. Its figure is worked out from the snapshot. */
export interface Home {
  snapshot: MoneySnapshot
  /** The latest first. */
  addedToday: readonly AddedRow[]
  glance: Glance
  /** Also those that ask again by now, for `answersKept` days. */
  putOff: readonly PutOff[]
}

/** For how many days Home still knows that somebody was asked, once the question is back. */
export const answersKept = 365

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
    return spentIn(sums.filter((one) => one.date === date))
  })

/** The rows of today with one more, another one in its place, or one less. */
export function withAdded(
  rows: Home["addedToday"],
  { id, row }: { id: string; row: AddedRow | null },
): Home["addedToday"] {
  if (row === null) return rows.filter((one) => one.id !== id)
  const isThere = rows.some((one) => one.id === id)
  return isThere ? rows.map((one) => (one.id === id ? row : one)) : [row, ...rows]
}

type Spending = Pick<Entry, "kind" | "date" | "amount" | "itemId">

/** The days of the chart with an entry added, or taken away again with the sign turned round. */
export function withSpent(
  days: readonly Paise[],
  { kind, date, amount, itemId }: Spending,
  { sign, today }: { sign: 1 | -1; today: DateKey },
): readonly Paise[] {
  if (itemId !== null || (kind !== "out" && kind !== "back")) return days
  const change = kind === "out" ? sign * amount : -sign * amount
  const at = days.length - 1 - daysBetween(date, today)
  return days.map((spent, day) => (day === at ? spent + change : spent))
}
