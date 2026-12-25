import type { Paise } from "@/shared/money"
import { type Entry, nextBill } from "@/modules/money/domain"
import { cardsIn, countedIn } from "./movements"
import type { MoneySnapshot } from "./snapshot"
import { windowOf } from "./window"

type Facts = Omit<MoneySnapshot, "everydayToday" | "loweredToday">

/** Whether buying something with an account lowers safe to spend. */
function lowersSafe(facts: Facts, accountId: string): boolean {
  const counts = countedIn(facts)
  if (counts(accountId)) return true
  const card = cardsIn(facts).find(({ account }) => account.id === accountId)?.account
  if (card === undefined || !counts(card.card.paidFromId)) return false
  // A purchase of today goes on the bill that closes next, which can wait for the salary.
  return (
    facts.settings.cardsPaidFrom === "now" ||
    nextBill(card, [], 0, facts.today).dueDate <= windowOf(facts).to
  )
}

/** Today's spending that settled no bill, and the part of it that lowered safe to spend. */
export function spentToday(
  entries: readonly Entry[],
  facts: Facts,
): { everydayToday: Paise; loweredToday: Paise } {
  const everyday = entries.filter(
    ({ kind, date, itemId }) => kind === "out" && date === facts.today && itemId === null,
  )
  const sum = (some: readonly Entry[]) => some.reduce((all, { amount }) => all + amount, 0)
  return {
    everydayToday: sum(everyday),
    loweredToday: sum(everyday.filter(({ accountId }) => lowersSafe(facts, accountId))),
  }
}
