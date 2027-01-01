import type { Area } from "@/shared/area"
import type { Paise } from "@/shared/money"
import type { DecisionCard, Facts, FoundCard } from "./card"
import { rules } from "./rules"

const areas: readonly Area[] = ["money", "health", "documents", "ideas"]

/** By the day it is due, then by area. The key keeps the order the same each time. */
const byDue = (a: DecisionCard, b: DecisionCard): number =>
  (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) ||
  areas.indexOf(a.area) - areas.indexOf(b.area) ||
  (a.key < b.key ? -1 : 1)

/** Whether somebody said that it can wait, and nothing has grown too far since. */
const isQuiet = ({ snapshot, putOff }: Facts, { key, missing }: FoundCard): boolean =>
  putOff.some(
    ({ key: said, until, amount }) =>
      said === key &&
      until > snapshot.today &&
      (amount === null || missing === undefined || missing.amount < amount + missing.step),
  )

/** The questions that somebody has to answer, the first one first. */
export function findCards(home: Facts, write: (amount: Paise) => string): readonly DecisionCard[] {
  const { today } = home.snapshot
  const asked = rules
    .flatMap(({ area, find }) => find(home, { today, write }).map((card) => ({ ...card, area })))
    .filter((card) => !isQuiet(home, card))
  return asked
    .filter(
      ({ unless }) => unless === undefined || !asked.some(({ key }) => key.startsWith(unless)),
    )
    .map(({ key, area, due, title, text, yes, no }) => ({ key, area, due, title, text, yes, no }))
    .toSorted(byDue)
}
