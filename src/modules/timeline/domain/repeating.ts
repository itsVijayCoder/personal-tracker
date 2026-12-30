import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { nextToChange } from "./change-item"
import { monthlyPrice } from "./horizon-sky"
import type { ItemInput } from "./item-input"
import { isLoanPayment, type Item, type ItemDetails, type ItemState } from "./item"
import { sidesIn } from "./movements"
import { mustBeConfirmed, nextOpen, openOccurrences } from "./open"
import type { MoneySnapshot } from "./snapshot"

/** An item that is changed by itself. */
type OwnItem = Item & { label: ItemInput["label"] }
const isOwn = (item: Item): item is OwnItem => !isLoanPayment(item)
/** What goes on comes last, also when it was moved to a day before one that ended. */
const inOrder = ({ item: one }: ItemState, { item: other }: ItemState): number =>
  Number(one.endsOn === null) - Number(other.endsOn === null) ||
  one.startsOn.localeCompare(other.startsOn)

/** Something that goes on: a bill, a subscription, income or a transfer, whatever its price was. */
export interface Repeating {
  /** As it goes on. A change starts from this one. */
  item: OwnItem
  details: ItemDetails
  next: {
    /** An old date that is still open can have another price. */
    item: Item
    due: DateKey
    /** The date has come, and only a person can say what became of it. */
    waits: boolean
  }
  /** The date from which a change holds. Null when there is none to come. */
  changesOn: DateKey | null
  /** It has a date after today, so there is something to end. */
  goesOn: boolean
}

/** What goes on, the next date first. The payment of a loan belongs to its account. */
export function repeatingIn(snapshot: MoneySnapshot): readonly Repeating[] {
  const { items, details, today } = snapshot
  const sides = sidesIn(snapshot)
  const nextOf = (state: ItemState): readonly Repeating["next"][] => {
    const { item } = state
    const [first] = openOccurrences(state, today, today)
    if (first !== undefined) {
      const { due, reopened } = first
      return [{ item, due, waits: reopened || mustBeConfirmed(item, sides) }]
    }
    const due = nextOpen(state, today)
    return due === null ? [] : [{ item, due, waits: false }]
  }

  const series = new Map<string, (ItemState & { item: OwnItem })[]>()
  for (const state of items) {
    const { item } = state
    if (!isOwn(item)) continue
    series.set(item.seriesId, [...(series.get(item.seriesId) ?? []), { ...state, item }])
  }
  return [...series.values()]
    .flatMap((states): Repeating[] => {
      const parts = states.toSorted(inOrder)
      const last = parts.at(-1)
      const [next] = parts.flatMap(nextOf)
      const known = last && details[last.item.id]
      if (last === undefined || next === undefined || known === undefined) return []
      return [
        {
          ...{ item: last.item, details: known, next },
          changesOn: nextToChange(last, today),
          goesOn: nextOpen(last, today) !== null,
        },
      ]
    })
    .toSorted((a, b) => (a.next.due < b.next.due ? -1 : a.next.due > b.next.due ? 1 : 0))
}

/** What they cost together in a month. A yearly price is one twelfth of itself. */
export const monthlyTotal = (all: readonly Repeating[]): Paise =>
  all.reduce((sum, { item }) => sum + monthlyPrice(item), 0)
