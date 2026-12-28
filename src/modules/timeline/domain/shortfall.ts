import { type DateKey, daysBetween } from "@/shared/date"
import type { Paise } from "@/shared/money"

/** Why there is nothing safe to spend. */
export interface Shortfall {
  /** How much is missing, above zero. */
  amount: Paise
  /** The lowest day. */
  date: DateKey
  /** `cards`: the balance would have been enough without them. */
  because: "balance" | "cards"
  /** For how many cards something is set aside. */
  cards: number
}

const format = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options })
const weekday = format({ weekday: "long" })
const month = format({ month: "short" })

/** "today", "on Tuesday" within a week, then "on 6 Jan". */
export function onDay(date: DateKey, today: DateKey): string {
  const days = daysBetween(today, date)
  if (days === 0) return "today"
  const day = new Date(`${date}T00:00:00Z`)
  return days < 7 ? `on ${weekday.format(day)}` : `on ${day.getUTCDate()} ${month.format(day)}`
}

/** "on Tuesday", or "once your card is paid". */
export const shortfallWhen = ({ date, because, cards }: Shortfall, today: DateKey): string =>
  because === "balance"
    ? onDay(date, today)
    : `once your ${cards === 1 ? "card is" : "cards are"} paid`

export const shortfallText = (
  short: Shortfall,
  today: DateKey,
  write: (amount: Paise) => string,
): string => `${write(short.amount)} short ${shortfallWhen(short, today)}`
