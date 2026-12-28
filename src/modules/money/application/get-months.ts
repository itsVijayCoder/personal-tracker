import { moneyMonthOf, startSettings } from "@/modules/timeline/domain"
import { addDays, type DateKey, daysBetween } from "@/shared/date"
import type { UseCase } from "@/shared/use-case"
import {
  addUpMonth,
  balancesBack,
  behaviourOf,
  changeOf,
  countsAfter,
  type Entry,
  type HistoryMonth,
  loanBalances,
  type MoneyHistory,
  type MoneyMonth,
  type MonthStart,
  type MonthView,
  type Span,
  type StoredAccount,
  usualDay,
} from "../domain"
import { guessSteps, upToDate } from "./cards"
import { itemOf } from "./items"
import { accountStates } from "./listed"
import type { MoneyReader, StoredHistory } from "./ports"
import { entryOf, seenEntryOf } from "./rows"

interface Ports<Read extends keyof MoneyReader> {
  money: Pick<MoneyReader, Read | "monthFacts">
  /** Until it can be chosen. */
  monthStart?: MonthStart
}

const earlier = (one: DateKey, other: DateKey): DateKey => (one < other ? one : other)

/** When the months are, and since when anything is known. */
async function readCalendar({ money, monthStart = startSettings.monthStart }: Ports<never>) {
  const { mainIncome, trackingSince, firstEntry } = await money.monthFacts()
  const items = mainIncome.map((row) => ({ item: itemOf(row), settlements: [] }))
  const known = [trackingSince, firstEntry].flatMap((date) => date ?? []).sort()
  const monthOn = (day: DateKey): MoneyMonth => moneyMonthOf(day, monthStart, items)
  return {
    ...{ monthOn, trackingSince, knownSince: known[0] ?? null },
    monthBefore: ({ start }: Span) => monthOn(addDays(start, -1)),
  }
}

/** What a month asks of an account, from its row. */
const holderOf = ({ id, behaviour }: Pick<StoredAccount, "id" | "behaviour">) =>
  behaviour === null ? { id, holder: "person" as const } : { id, holder: "me" as const, behaviour }

/** Where the money of a month went, against the same days of the month before. */
export const makeGetMonth =
  (ports: Ports<"month">): UseCase<{ start?: DateKey | undefined }, MonthView> =>
  async ({ start }, { today }) => {
    const { monthOn, monthBefore, trackingSince, knownSince } = await readCalendar(ports)
    // Before all that is known there is nothing to see, and nothing but this month to come.
    const oldest = earlier(knownSince ?? today, today)
    const day = start === undefined || start > today ? today : start < oldest ? oldest : start
    const month = monthOn(day)
    const last = monthBefore(month)
    const days = daysBetween(month.start, earlier(today, month.end))
    const before = { start: last.start, end: earlier(addDays(last.start, days), last.end) }

    const rows = await ports.money.month({ month, before, today })
    const known = {
      accounts: rows.accounts.map(holderOf),
      parents: new Map(
        rows.smaller.flatMap(({ id, parentId }) => (parentId ? [[id, parentId]] : [])),
      ),
    }
    const totals = addUpMonth(month, rows.sums, known)
    const isWhole = trackingSince !== null && trackingSince <= last.start
    const { spending, byCategory } = addUpMonth({ ...last, ...before }, rows.sums, known)
    return {
      ...{ today, month, trackingSince, totals },
      before: knownSince !== null && knownSince <= last.end ? last.start : null,
      after: month.end < today ? addDays(month.end, 1) : null,
      usualDay: trackingSince && usualDay(totals.everyday, month, today, trackingSince),
      lastMonth: isWhole ? { spending, byCategory } : null,
      biggest: rows.biggest.map(seenEntryOf),
    }
  }

/** What each account had at the end of each month, and before the first one. */
function balancesIn(rows: StoredHistory, whole: readonly Span[], today: DateKey) {
  // Nothing of the days to come has happened, and no interest was added for them.
  const months = whole.map(({ start, end }) => ({ start, end: earlier(end, today) }))
  const { sums, checks, sinceChecks, loanEntries } = rows
  // What the app takes for paid and has not stored yet counts here as everywhere.
  const guessed = guessSteps(rows.stored, today).flatMap(({ before, after }) => [
    ...(before === null ? [] : [{ entry: entryOf(before), sign: -1 }]),
    ...(after === null ? [] : [{ entry: entryOf(after), sign: 1 }]),
  ])
  const entries = loanEntries.map(entryOf)
  const inPlace = Map.groupBy(sums, ({ place }) => place)
  const sinceCheck = Map.groupBy(sinceChecks, ({ checkId }) => checkId)

  return accountStates(upToDate(rows.stored, today), today).map(({ account, balance }) => {
    const { id } = account
    const own = checks.filter(({ accountId }) => accountId === id)
    if (account.holder === "me" && behaviourOf(account.behaviour).addsInterest) {
      const ends = loanBalances(account, own, entries, months)
      return { accountId: id, ends }
    }
    const added = (some: readonly Parameters<typeof changeOf>[0][] = []) =>
      some.reduce((sum, one) => sum + changeOf(one, id), 0)
    const guessedIn = (counts: (entry: Entry) => boolean) =>
      guessed.reduce(
        (sum, { entry, sign }) => (counts(entry) ? sum + sign * changeOf(entry, id) : sum),
        0,
      )
    const ends = balancesBack(balance, own, months, {
      inMonth: (place) => {
        const month = months[place]
        const isIn = ({ date }: Entry) =>
          month !== undefined && date >= month.start && date <= month.end
        return added(inPlace.get(place)) + guessedIn(isIn)
      },
      since: (check, end) =>
        added(sinceCheck.get(check.id)) +
        guessedIn((entry) => entry.date <= end && countsAfter(check, entry)),
    })
    return { accountId: id, ends }
  })
}

/** What came in and went out in the last months, and what every account had. */
export const makeGetHistory =
  (ports: Ports<"history">): UseCase<{ months: number }, MoneyHistory> =>
  async ({ months: count }, { today }) => {
    const { monthOn, monthBefore, knownSince } = await readCalendar(ports)
    const months = [monthOn(today)]
    for (let left = count; left > 0; left--) {
      const [oldest] = months
      if (oldest !== undefined) months.unshift(monthBefore(oldest))
    }
    const rows = await ports.money.history(months, today)
    const known = { accounts: rows.stored.accounts.map(holderOf), parents: new Map() }
    const entries = rows.sums.flatMap(({ place, due, ...sum }) => {
      const date = due ?? months[place ?? -1]?.start
      return date === undefined ? [] : [{ ...sum, date, categoryId: null, itemId: null }]
    })
    const flowsIn = (month: MoneyMonth): HistoryMonth["flows"] => {
      if (knownSince === null || month.end < knownSince) return null
      const { income, spending, toLoans } = addUpMonth(month, entries, known)
      return { income, spending, toLoans }
    }
    return {
      today,
      months: months.slice(1).map((month) => ({ ...month, flows: flowsIn(month) })),
      balances: balancesIn(rows, months, today),
    }
  }
