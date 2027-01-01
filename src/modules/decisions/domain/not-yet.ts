import { addDays, type DateKey } from "@/shared/date"
import { type Choice, quietly } from "./card"

/** The answer that only makes a card quiet for some days. */
export const notYet = (key: string, days: number, today: DateKey): Choice => ({
  label: "Not yet",
  does: quietly(
    [{ key, until: addDays(today, days), amount: null }],
    days === 1 ? "Asks again tomorrow" : `Asks again in ${String(days)} days`,
  ),
})
