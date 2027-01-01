"use client"

import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { monthText } from "@/components/text/day"
import type { OwedLoan } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"

/** Where the interest of a loan is counted as nothing, wherever a day or an interest is said. */
const noRate = "Its rate is not known, so its interest is counted as nothing."

/**
 * When a loan is gone at its own payment, or why it never is. While amounts are hidden it says only
 * what is missing, as how long it takes would say how much is owed.
 */
export function usePayoffWords(today: DateKey) {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  return ({ alone, rateKnown }: OwedLoan): { text: string; needsYou: boolean } => {
    const said = (text: string, needsYou = !rateKnown) => ({
      text: rateKnown ? text : `${text} ${noRate}`,
      needsYou,
    })
    if (alone === null) return said("No monthly payment is planned for it.", true)
    if (hidden) return { text: rateKnown ? "" : "Its rate is not known.", needsYou: !rateKnown }
    switch (alone.ends) {
      case "on":
        return said(`Gone in ${monthText(alone.date.slice(0, 7), today)}.`)
      case "cleared":
        return said("The payment of today clears it.")
      case "never":
        return said(
          `At this payment it never clears. ${write(alone.smallest)} a month would clear it.`,
          true,
        )
      case "too-late":
        return said("At this payment it takes more than a hundred years.", true)
    }
  }
}
