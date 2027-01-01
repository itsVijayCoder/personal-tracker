import type { Stored } from "../../src/shared/commit"
import type { MemoryStore } from "./store"

/**
 * The same tables, whose rows come in an order that says nothing about when they were stored. A
 * database promises no other one. It is the same in every run, so that what fails can fail again.
 */
export function inNoOrder<R>(store: MemoryStore<R>): MemoryStore<R> {
  const places = new Map<string, number>()
  const placeOf = (id: string): number => {
    const known = places.get(id)
    if (known !== undefined) return known
    const place = Math.imul(places.size + 1, 0x9e3779b1)
    places.set(id, place)
    return place
  }
  return {
    ...store,
    rows: (table) =>
      store
        .rows(table)
        .map((row) => ({ row, place: placeOf((row as R[typeof table] & Stored).id) }))
        .sort((a, b) => a.place - b.place)
        .map(({ row }) => row),
  }
}
