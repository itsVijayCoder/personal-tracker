import type { Home } from "@/modules/timeline/domain"
import type { Area } from "@/shared/area"
import type { Paise } from "@/shared/money"
import type { DecisionCard } from "./card"
import { rules } from "./rules"

const areas: readonly Area[] = ["money", "health", "documents", "ideas"]

/** By the day it is due, then by area. The key keeps the order the same each time. */
const byDue = (a: DecisionCard, b: DecisionCard): number =>
  (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) ||
  areas.indexOf(a.area) - areas.indexOf(b.area) ||
  (a.key < b.key ? -1 : 1)

/** The questions that somebody has to answer, the first one first. */
export function findCards(
  home: Pick<Home, "snapshot" | "putOff">,
  write: (amount: Paise) => string,
): readonly DecisionCard[] {
  const { today } = home.snapshot
  const quiet = new Set(home.putOff.flatMap(({ key, until }) => (until > today ? [key] : [])))
  return rules
    .flatMap(({ area, find }) => find(home, { today, write }).map((card) => ({ ...card, area })))
    .filter(({ key }) => !quiet.has(key))
    .toSorted(byDue)
}
