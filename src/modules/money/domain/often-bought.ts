import type { Paise } from "@/shared/money"
import { nameKey } from "./name"
import type { StoredEntry } from "./stored"

/** Something that is bought often, as it was the last time. */
export interface OftenBought extends Pick<StoredEntry, "id" | "accountId" | "categoryId" | "note"> {
  amount: Paise
}

/** How far back it is counted. */
export const oftenDays = 25
const most = 6

/** What was bought most often, by note and category, each as the last time. Newest entries first. */
export function oftenIn(entries: readonly OftenBought[]): readonly OftenBought[] {
  const groups = Map.groupBy(entries, ({ note, categoryId }) => `${categoryId} ${nameKey(note)}`)
  return [...groups.values()]
    .sort((a, b) => b.length - a.length)
    .flatMap(([last]) => (last === undefined ? [] : [last]))
    .slice(0, most)
    .map(({ id, accountId, categoryId, note, amount }) => ({
      ...{ id, accountId, categoryId, note, amount },
    }))
}
