import {
  cancelledText,
  cancelPage,
  firstDate,
  type MoneySnapshot,
  type Repeating,
  repeatingIn,
  timelineContracts,
  usesLately,
} from "@/modules/timeline/domain"
import { addDays, type DateKey, daysBetween } from "@/shared/date"
import { act, type DecisionCard, quietly } from "./card"

/** For this long nobody asks again about something that is kept. */
const keptDays = 90
const trialDays = 3
const chargeDays = 7
/** From so many uses in four weeks on, it is worth its price to somebody. */
const usedEnough = 4

export const trialKey = (id: string, ends: DateKey) => `trial:${id}:${ends}`
export const unusedKey = (id: string) => `unused:${id}`

/** Subscriptions that go on, so that there is something to cancel. */
export const subscriptionsIn = (snapshot: MoneySnapshot): readonly Repeating[] =>
  repeatingIn(snapshot).filter(({ item, goesOn }) => item.label === "subscription" && goesOn)

const isWithin = (date: DateKey, days: number, today: DateKey): boolean =>
  date >= today && daysBetween(today, date) <= days

/** The day on which its trial ends, when that is near and nothing was charged yet. */
export function trialEnding({ item, next }: Repeating, today: DateKey): DateKey | null {
  const { trialEnds } = item
  if (trialEnds === null || next.due !== firstDate(item)) return null
  return isWithin(trialEnds, trialDays, today) ? trialEnds : null
}

/** How little it was used, when it takes money soon. Null when that is not so, or not known. */
export function littleUsed({ details, next }: Repeating, today: DateKey): number | null {
  if (!details.tracksUse || !isWithin(next.due, chargeDays, today)) return null
  const uses = usesLately(details.uses, today)
  return uses !== null && uses < usedEnough ? uses : null
}

/** Both cards of a subscription are answered in the same way. */
export const keepOrCancel = (
  { item, details, next }: Repeating,
  keys: readonly string[],
  today: DateKey,
): Pick<DecisionCard, "yes" | "no"> => ({
  yes: {
    label: "Keep it",
    does: quietly(
      keys.map((key) => ({ key, until: addDays(today, keptDays), amount: null })),
      `${item.name} stays. Nothing asks for 90 days`,
    ),
  },
  no: {
    label: "Cancel it",
    does: {
      ...act(
        timelineContracts.endItem,
        { id: item.id, version: details.version },
        cancelledText({ item, next }, today),
      ),
      ...cancelPage(details),
    },
  },
})

export const tellThem = "If you cancel it, tell the provider too."
