import { addDays, type DateKey, daysBetween } from "@/shared/date"
import type { Paise } from "@/shared/money"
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
  type MonthView,
  type Span,
  type StoredAccount,
  usualDay,
} from "../domain"
import { earlier, type MonthPorts, readCalendar } from "./calendar"
import type { EntryStep } from "./after"
import { withGuesses } from "./cards"
import { accountStates } from "./listed"
import type { StoredHistory } from "./ports"
import { entryOf, seenEntryOf } from "./rows"

/** What a month asks of an account, from its row. */
const holderOf = ({ id, behaviour }: Pick<StoredAccount, "id" | "behaviour">) =>
  behaviour === null ? { id, holder: "person" as const } : { id, holder: "me" as const, behaviour }

/** Where the money of a month went, against the same days of the month before. */
export const makeGetMonth =
  (ports: MonthPorts<"month">): UseCase<{ start?: DateKey | undefined }, MonthView> =>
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

/** What entries, or sums of them, did to an account. */
export const addedTo =
  (id: string) =>
  (some: readonly Parameters<typeof changeOf>[0][] = []): Paise =>
    some.reduce((sum, one) => sum + changeOf(one, id), 0)

/** What the app takes for paid and has not stored yet, which counts here as everywhere. */
export function guessesIn(steps: readonly EntryStep[]) {
  const guessed = steps.flatMap(({ before, after }) => [
    ...(before === null ? [] : [{ entry: entryOf(before), sign: -1 }]),
    ...(after === null ? [] : [{ entry: entryOf(after), sign: 1 }]),
  ])
  return (id: string, counts: (entry: Entry) => boolean): Paise =>
    guessed.reduce(
      (sum, { entry, sign }) => (counts(entry) ? sum + sign * changeOf(entry, id) : sum),
      0,
    )
}

/** What each account had at the end of each month, and before the first one. */
function balancesIn(rows: StoredHistory, whole: readonly Span[], today: DateKey) {
  // Nothing of the days to come has happened, and no interest was added for them.
  const months = whole.map(({ start, end }) => ({ start, end: earlier(end, today) }))
  const { sums, checks, sinceChecks, loanEntries } = rows
  const { stored, steps } = withGuesses(rows.stored, today)
  const guessed = guessesIn(steps)
  const entries = loanEntries.map(entryOf)
  const inPlace = Map.groupBy(sums, ({ place }) => place)
  const sinceCheck = Map.groupBy(sinceChecks, ({ checkId }) => checkId)

  return accountStates(stored, today).map(({ account, balance }) => {
    const { id } = account
    const own = checks.filter(({ accountId }) => accountId === id)
    if (account.holder === "me" && behaviourOf(account.behaviour).addsInterest) {
      const ends = loanBalances(account, own, entries, months)
      return { accountId: id, ends }
    }
    const added = addedTo(id)
    const guessedIn = (counts: (entry: Entry) => boolean) => guessed(id, counts)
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
  (ports: MonthPorts<"history">): UseCase<{ months: number }, MoneyHistory> =>
  async ({ months: count }, { today }) => {
    const { lastMonths, knownSince } = await readCalendar(ports)
    const months = lastMonths(today, count)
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
