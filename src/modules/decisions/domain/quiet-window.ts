import { type MoneySnapshot, windowOf } from "@/modules/timeline/domain"
import { addDays, type DateKey } from "@/shared/date"

/**
 * What the key of a card about the days up to payday ends with, and how long "Got it" holds. After a
 * payday it is another question. Without one the window moves on each day, so its name must not.
 */
export function quietWindow(snapshot: Pick<MoneySnapshot, "today" | "mainIncome">): {
  name: string
  until: DateKey
} {
  const { covers, to } = windowOf(snapshot)
  const until = addDays(to, 1)
  if (covers === "until-payday") return { name: until, until }
  const late = snapshot.mainIncome?.late
  return { name: covers === "late-income" && late ? `late-${late}` : covers, until }
}
