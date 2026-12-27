import * as z from "zod"
import { invariant } from "./invariant"

/** A day as YYYY-MM-DD. It has no time and no time zone, so it cannot shift. */
export type DateKey = `${number}-${number}-${number}`

const calendarDay = z.iso.date()
const isDateKey = (value: unknown): value is DateKey => calendarDay.safeParse(value).success

export const dateKey: z.ZodType<DateKey> = z.custom<DateKey>(isDateKey, "This day does not exist")

const dayInMs = 86_400_000

// Days are counted in UTC, where every day has 24 hours.
const toMs = (date: DateKey) => Date.parse(`${date}T00:00:00Z`)

/** For a day that is known to exist, so that only its year can be one that has no key. */
const hasFourDigitYear = (key: string): key is DateKey => /^\d{4}-/.test(key)

const twoDigits = (value: number) => (value < 10 ? `0${value}` : `${value}`)

function keyOf(year: number, month: number, day: number): DateKey {
  const key = `${String(year).padStart(4, "0")}-${twoDigits(month)}-${twoDigits(day)}`
  invariant(hasFourDigitYear(key), `${key} is not a day`)
  return key
}

/** A day as the number YYYYMMDD. Of two days, the earlier one is the smaller number. */
type DayNumber = number

export function numberOf(date: DateKey): DayNumber {
  let number = 0
  for (let at = 0; at < date.length; at++) {
    const digit = date.charCodeAt(at) - 48
    // The hyphens are below zero.
    if (digit >= 0) number = number * 10 + digit
  }
  return number
}

export const dayOf = (number: DayNumber): DateKey =>
  keyOf(Math.floor(number / 10_000), Math.floor(number / 100) % 100, number % 100)

const inNumber = (year: number, month: number, day: number): DayNumber =>
  year * 10_000 + month * 100 + day

function lengthOf(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31
}

function partsOf(date: DateKey) {
  const number = numberOf(date)
  return {
    year: Math.floor(number / 10_000),
    month: Math.floor(number / 100) % 100,
    day: number % 100,
  }
}

const toKey = (date: Date): DateKey =>
  keyOf(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())

export function addDays(date: DateKey, days: number): DateKey {
  invariant(Number.isInteger(days), "a part of a day")
  return toKey(new Date(toMs(date) + days * dayInMs))
}

const isDayOfMonth = (day: number) => Number.isInteger(day) && day >= 1 && day <= 31

/** The same day of another month, or `day` if given. A day the month lacks becomes its last day. */
export function addMonths(date: DateKey, months: number, day?: number): DateKey {
  invariant(Number.isInteger(months), "a part of a month")
  const from = partsOf(date)
  const wanted = day ?? from.day
  invariant(isDayOfMonth(wanted), "a day no month has")

  const month = from.month - 1 + months
  const [year, inYear] = [from.year + Math.floor(month / 12), ((month % 12) + 12) % 12]
  return keyOf(year, inYear + 1, Math.min(wanted, lengthOf(year, inYear + 1)))
}

// Home walks through thousands of days in a row, and most of them are settled. So the two below
// count on from the last one, and give numbers. A key is only made for a day that is wanted.

/** A day, and every so many days after it. It never ends. */
export function* everyDays(first: DateKey, days: number): Generator<DayNumber, never> {
  invariant(Number.isInteger(days) && days > 0, "a step of whole days")
  let { year, month, day } = partsOf(first)
  for (;;) {
    yield inNumber(year, month, day)
    day += days
    for (let length = lengthOf(year, month); day > length; length = lengthOf(year, month)) {
      day -= length
      month = month === 12 ? 1 : month + 1
      if (month === 1) year++
    }
  }
}

/** A day of the month of `first`, and of every so many months after it. It never ends. */
export function* everyMonths(
  first: DateKey,
  months: number,
  day: number,
): Generator<DayNumber, never> {
  invariant(Number.isInteger(months) && months > 0, "a step of whole months")
  invariant(isDayOfMonth(day), "a day no month has")
  let { year, month } = partsOf(first)
  for (;;) {
    yield inNumber(year, month, Math.min(day, lengthOf(year, month)))
    month += months
    year += Math.floor((month - 1) / 12)
    month = ((month - 1) % 12) + 1
  }
}

export const daysBetween = (from: DateKey, to: DateKey): number => (toMs(to) - toMs(from)) / dayInMs

function exists(zone: string): boolean {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: zone }).format(0) !== ""
  } catch {
    return false
  }
}

/** The name of a time zone, as a phone gives it, such as Asia/Kolkata. */
export const timeZone = z.string().max(64).refine(exists, "This time zone does not exist")

const formats = new Map<string, Intl.DateTimeFormat>()

/** Kept, as every request needs one, and making it takes far longer than using it. */
function formatIn(timeZone: string): Intl.DateTimeFormat {
  const known = formats.get(timeZone)
  if (known !== undefined) return known
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
  formats.set(timeZone, format)
  return format
}

function localTime(now: number, timeZone: string): Record<string, string> {
  const format = formatIn(timeZone)
  return Object.fromEntries(format.formatToParts(now).map(({ type, value }) => [type, value]))
}

export function todayIn(now: number, timeZone: string): DateKey {
  const { year, month, day } = localTime(now, timeZone)
  return dateKey.parse(`${year}-${month}-${day}`)
}

/** What a clock on the wall shows, as minutes since midnight. */
export function minutesInto(now: number, timeZone: string): number {
  const { hour, minute } = localTime(now, timeZone)
  return Number(hour) * 60 + Number(minute)
}

/** What a clock on the wall is ahead of UTC at a moment. */
function aheadOfUtc(now: number, timeZone: string): number {
  const day = toMs(todayIn(now, timeZone))
  return day + minutesInto(now, timeZone) * 60_000 - Math.floor(now / 60_000) * 60_000
}

const starts = new Map<string, number>()
/** More than a request ever asks about. */
const mostStarts = 64

/**
 * The first moment of a day somewhere. Where the clocks are changed at midnight, that is not 0:00.
 * Kept, as every figure of a card asks for the same few days, and a time zone is slow to ask.
 */
export function startOf(date: DateKey, timeZone: string): number {
  const key = `${date} ${timeZone}`
  const known = starts.get(key)
  if (known !== undefined) return known
  const inUtc = toMs(date)
  const moments = [inUtc - dayInMs, inUtc + dayInMs]
    .map((near) => inUtc - aheadOfUtc(near, timeZone))
    .sort((a, b) => a - b)
  const first = moments.find((moment) => todayIn(moment, timeZone) === date)
  invariant(first !== undefined, `${date} starts nowhere`)
  if (starts.size >= mostStarts) starts.clear()
  starts.set(key, first)
  return first
}
