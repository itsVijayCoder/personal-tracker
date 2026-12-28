import { shortDayText, wholeDayText } from "@/components/text/day"
import { daysBetween } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { type Ahead, type MoneySnapshot, openOccurrences, shortfallText } from "../domain"

interface About {
  snapshot: MoneySnapshot
  ahead: Ahead
  /** Writes an amount as the owner wants it, hidden too. */
  write: (amount: Paise) => string
}

interface Words {
  above: string
  amount: Paise
  below: string
}

/** The name of the main income that waits. */
export function lateIncomeName({ items, mainIncome }: MoneySnapshot): string {
  const late = items.find(
    (state) =>
      state.item.isMainIncome &&
      mainIncome?.late != null &&
      openOccurrences(state, mainIncome.late, mainIncome.late).length > 0,
  )
  return late?.item.name ?? "Salary"
}

/** What stands under safe to spend: how long it has to last, or why there is none. */
function lastsFor({ snapshot, ahead: { safe }, write }: About): string {
  const { short, window, perDay } = safe
  if (short !== null) return shortfallText(short, snapshot.today, write)
  if (window.covers === "late-income") {
    return `${lateIncomeName(snapshot)} not in yet, covering the next ${window.days} days`
  }
  const until =
    window.covers === "until-payday" ? "until payday" : `for the next ${window.days} days`
  return perDay === 0 ? until : `${until}, about ${write(perDay)} a day`
}

/** The figure of Home with its words: at rest what is safe to spend, else the balance of a day. */
export function wordsFor({ day, ...about }: About & { day: number }): Words {
  const { snapshot, ahead } = about
  const chosen = ahead.days[day]
  if (day === 0 || chosen === undefined)
    return { above: "Safe to spend", amount: ahead.safe.amount, below: lastsFor(about) }
  const { date, balance } = chosen
  const payday = snapshot.mainIncome?.payday ?? null
  const left = payday === null ? -1 : daysBetween(date, payday)
  return {
    above: wholeDayText(date),
    amount: balance,
    below:
      left === 0
        ? "Payday"
        : left < 0
          ? "balance that day"
          : `balance that day, ${left} ${left === 1 ? "day" : "days"} to payday`,
  }
}

/** The days as a screen reader reads them out, and the few that have a label under the line. */
export function daysInWords({ snapshot, ahead: { safe, days }, write }: About) {
  const { today } = snapshot
  const { amount, short } = safe
  const now = short === null ? `${write(amount)} safe to spend` : shortfallText(short, today, write)
  return days.map(({ date, balance }, day) => ({
    name: day === 0 ? `Today, ${now}` : `${wholeDayText(date, "long")}, ${write(balance)}`,
    label: day % 7 === 0 ? shortDayText(date, today) : undefined,
  }))
}
