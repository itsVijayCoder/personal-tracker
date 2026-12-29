import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { isLoanPayment, type Item } from "./item"
import { countedIn, type Movement } from "./movements"
import type { DayProjection } from "./project"
import type { MoneySnapshot } from "./snapshot"

/** Something that is planned, as a row says it. */
export interface ComingRow {
  id: string
  /** The day it is due, which can have passed. */
  date: DateKey
  name: string
  amount: Paise
  kind: Item["entryKind"]
  /** What it does to the money that can be spent. `moved` changes nothing about it. */
  tone: "in" | "out" | "moved"
  /** It was due, and only a person can say what became of it. */
  waits: Item["entryKind"] | null
  leads: ComingTo
}

/** What a row is about, by the id that opens it. */
export type ComingTo =
  | { to: "series"; seriesId: string }
  | { to: "payment-of"; accountId: string }
  | { to: "bill-of"; accountId: string }

const rowOf = (
  move: Movement,
  { counts, today }: { counts: (accountId: string) => boolean; today: DateKey },
): ComingRow => {
  const change = move.effects
    .filter(({ accountId }) => counts(accountId))
    .reduce((sum, { amount }) => sum + amount, 0)
  const tone = change === 0 ? "moved" : change > 0 ? "in" : "out"
  const { amount } = move
  if (move.of === "card-bill") {
    const { card, bill } = move
    return {
      ...{ id: `${card.id} ${bill.statementDate}`, date: bill.dueDate, name: `${card.name} bill` },
      ...{ amount, kind: "move", tone, waits: bill.dueDate < today ? "move" : null },
      leads: { to: "bill-of", accountId: card.id },
    }
  }
  const { item, due, awaited } = move
  const { entryKind: kind } = item
  return {
    ...{ id: `${item.id} ${due}`, date: due, name: item.name, amount, kind, tone },
    waits: due < today || (due === today && awaited) ? kind : null,
    // The payment of a loan is changed with its account.
    leads:
      isLoanPayment(item) && item.toAccountId !== null
        ? { to: "payment-of", accountId: item.toAccountId }
        : { to: "series", seriesId: item.seriesId },
  }
}

/** What some days hold, by the day it was due. */
export function comingIn(
  days: readonly Pick<DayProjection, "movements">[],
  snapshot: MoneySnapshot,
): readonly ComingRow[] {
  const about = { counts: countedIn(snapshot), today: snapshot.today }
  return days
    .flatMap(({ movements }) => movements.map((move) => rowOf(move, about)))
    .toSorted((one, other) => one.date.localeCompare(other.date))
}

/** Money that should come in, on the day it is due. */
export interface Expected extends Pick<ComingRow, "id" | "date" | "name" | "amount"> {
  /** It was due and nobody has said that it came. */
  isLate: boolean
}

/** The income that some days hold, for any account. No figure counts on it. */
export const expectedIn = (
  days: readonly Pick<DayProjection, "movements">[],
): readonly Expected[] =>
  days
    .flatMap(({ movements }) => movements)
    .flatMap((move) => {
      if (move.of !== "item" || move.item.entryKind !== "in") return []
      const { item, due, awaited, amount } = move
      return [{ id: `${item.id} ${due}`, date: due, name: item.name, amount, isLate: awaited }]
    })
    .toSorted((one, other) => one.date.localeCompare(other.date))
