import { addDays, type DateKey } from "@/shared/date"
import { act, type Choice } from "./card"
import { decisionContracts } from "./contracts"

/** The answer that only makes a card quiet for some days. */
export const notYet = (key: string, days: number, today: DateKey): Choice => ({
  label: "Not yet",
  does: act(
    decisionContracts.putOff,
    { key, until: addDays(today, days) },
    days === 1 ? "Asks again tomorrow" : `Asks again in ${String(days)} days`,
  ),
})
