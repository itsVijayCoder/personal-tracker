import type { StoredAccount, StoredCheck, StoredEntry } from "../../src/modules/money/domain"
import type { DateKey } from "../../src/shared/date"
import type { Start } from "../memory/world"

/*
 * What a month and a history come to, worked out slowly from every row there is: one day after the
 * other, and one entry after the other. It shares no code with `src`, only the shape of a row.
 */

/** Days are counted from 1 January 1970. */
type Day = number
const dayInMs = 86_400_000
const toDay = (key: string): Day => Math.round(Date.parse(`${key}T00:00:00Z`) / dayInMs)
const toKey = (day: Day) => new Date(day * dayInMs).toISOString().slice(0, 10) as DateKey
const inMonth = (day: Day) => new Date(day * dayInMs).getUTCDate()

/** The same day of the next month, or its last day where it has no such day. */
function monthLater(day: Day): Day {
  let next = day + 1
  while (inMonth(next) !== inMonth(day)) {
    // Past the end of the next month, which is shorter.
    if (inMonth(next) === 1 && next > day + 28 && inMonth(day) > 28) return next - 1
    next++
  }
  return next
}

/** When every month starts: a day from 1 to 28. */
export interface Household {
  rows: Start
  monthStarts: number
  today: DateKey
}

interface PlainMonth {
  start: Day
  end: Day
}

/** The month that holds a day, and those before it, the oldest first. */
function monthsUpTo({ monthStarts }: Household, day: Day, count: number): PlainMonth[] {
  const months: PlainMonth[] = []
  let start = day
  while (months.length < count) {
    while (inMonth(start) !== monthStarts) start--
    let end = start + 1
    while (inMonth(end + 1) !== monthStarts) end++
    months.unshift({ start, end })
    start--
  }
  return months
}

const entriesOf = ({ rows, today }: Household) =>
  (rows.transactions ?? []).filter(({ date }) => toDay(date) <= toDay(today))

/** What an entry does to an account. */
function changeIn(entry: StoredEntry, id: string): number {
  if (entry.toAccountId === id) return entry.amount
  if (entry.accountId !== id) return 0
  return entry.kind === "in" || entry.kind === "back" ? entry.amount : -entry.amount
}

/** The day in whose month an entry counts: that of a salary is the day it was due. */
function dayFor({ rows }: Household, entry: StoredEntry): Day {
  const settled = rows.settlements?.find(({ transactionId }) => transactionId === entry.id)
  const item = rows.items?.find(({ id }) => id === settled?.itemId)
  return toDay(settled !== undefined && item?.isMainIncome === true ? settled.date : entry.date)
}

const byId = <T extends { id: string | null }>(all: T[]) =>
  all.sort((a, b) => ((a.id ?? "") < (b.id ?? "") ? -1 : 1))

function totalsOf(home: Household, { start, end }: PlainMonth) {
  const { accounts = [], categories = [] } = home.rows
  const inIt = entriesOf(home).filter((entry) => {
    const day = dayFor(home, entry)
    return day >= start && day <= end
  })
  const spentBy = (some: StoredEntry[]) =>
    some.reduce((sum, { kind, amount }) => {
      return kind === "out" ? sum + amount : kind === "back" ? sum - amount : sum
    }, 0)
  const spent = inIt.filter(({ kind }) => kind === "out" || kind === "back")
  const sumOf = (some: StoredEntry[]) => some.reduce((sum, { amount }) => sum + amount, 0)
  const changeOf = (which: (account: StoredAccount) => boolean) =>
    accounts
      .filter(which)
      .reduce((sum, { id }) => inIt.reduce((all, entry) => all + changeIn(entry, id), sum), 0)

  const byDay = []
  for (let day = start; day <= end; day++) {
    const own = spent.filter((entry) => dayFor(home, entry) === day)
    if (own.length === 0) continue
    byDay.push({
      date: toKey(day),
      spending: spentBy(own),
      everyday: spentBy(own.filter(({ itemId }) => itemId === null)),
    })
  }

  const byCategory = []
  for (const main of [null, ...categories.filter(({ parentId }) => parentId === null)]) {
    const inside = [main, ...categories.filter(({ parentId }) => parentId === main?.id)]
    const parts = inside.flatMap((one) => {
      const id = one?.id ?? null
      const own = spent.filter(({ categoryId }) => categoryId === id)
      return own.length === 0 ? [] : [{ id, amount: spentBy(own) }]
    })
    if (parts.length === 0) continue
    const amount = parts.reduce((sum, part) => sum + part.amount, 0)
    const ids = parts.map(({ id }) => id)
    const largestBill = Math.max(
      0,
      ...(home.rows.items ?? []).map((item) =>
        spentBy(spent.filter((one) => one.itemId === item.id && ids.includes(one.categoryId))),
      ),
    )
    byCategory.push({ id: main?.id ?? null, amount, largestBill, parts: byId(parts) })
  }

  const paid = spent.filter(({ kind }) => kind === "out")
  const byAccount = accounts.flatMap(({ id, holder }) => {
    const own = paid.filter(({ accountId }) => accountId === id)
    return holder === "person" || own.length === 0 ? [] : [{ id, amount: sumOf(own) }]
  })
  const people = accounts.filter(({ holder }) => holder === "person").map(({ id }) => id)

  const income = sumOf(inIt.filter(({ kind }) => kind === "in"))
  const spending = spentBy(spent)
  const saved = changeOf(({ behaviour }) => behaviour === "aside")
  const lent = changeOf(({ holder }) => holder === "person")
  const toLoans = changeOf(({ behaviour }) => behaviour === "loan")
  return {
    ...{ income, spending, saved, lent, toLoans },
    everyday: spentBy(spent.filter(({ itemId }) => itemId === null)),
    notSpentYet: income - spending - saved - lent - toLoans,
    ...{ byDay, byCategory: byId(byCategory), byAccount: byId(byAccount) },
    refunds: sumOf(spent.filter(({ kind }) => kind === "back")),
    writtenOff: sumOf(paid.filter(({ accountId }) => people.includes(accountId))),
  }
}

/** The first day of which anything is known. */
function knownSince({ rows }: Household): Day {
  const since = rows.settings?.[0]?.trackingSince ?? null
  const days = (rows.transactions ?? []).map(({ date }) => toDay(date))
  return Math.min(...days, since === null ? Infinity : toDay(since))
}

export function plainMonth(home: Household, date: DateKey) {
  const today = toDay(home.today)
  const since = home.rows.settings?.[0]?.trackingSince ?? null
  // A day to come is one of this month, and one before all that is known leads to the first of that.
  const day = Math.min(Math.max(toDay(date), knownSince(home)), today)
  const [before, month] = monthsUpTo(home, day, 2)
  if (before === undefined || month === undefined) throw new Error("two months were asked for")

  const totals = totalsOf(home, month)
  const last = Math.min(today, month.end)
  const first = since === null ? null : Math.max(month.start, toDay(since))
  const days = first === null ? 0 : last - first + 1
  // As many days of the month before, or all that it has.
  const same = Math.min(before.start + (last - month.start), before.end)
  const { spending, byCategory } = totalsOf(home, { start: before.start, end: same })
  return {
    month: { start: toKey(month.start), end: toKey(month.end) },
    hasBefore: before.end >= knownSince(home),
    hasAfter: month.end < today,
    totals,
    usualDay: days < 7 ? null : Math.round(totals.everyday / days),
    lastMonth: since !== null && toDay(since) <= before.start ? { spending, byCategory } : null,
  }
}

/** Whether a figure that was read holds an entry already. */
function isIn(check: StoredCheck, entry: StoredEntry): boolean {
  const [read, day] = [toDay(check.date), toDay(entry.date)]
  if (day > read) return false
  const leaves = entry.accountId === check.accountId
  // A statement leaves out what a shop charged in its last days and somebody moved to the next.
  if (check.ofStatement && leaves && entry.nextBill && day >= read - 5) return false
  if (day < read) return true
  return (leaves ? entry.beforeCheck : entry.toBeforeCheck) || entry.enteredAt <= check.checkedAt
}

/** The check that says most about the end of a month: of its own, of the next one that has any, or
 * the last there was. Null when the account was not known yet. */
function checkFor(checks: StoredCheck[], { start, end }: PlainMonth): StoredCheck | null {
  const inOrder = checks.toSorted(
    (a, b) => toDay(a.date) - toDay(b.date) || a.checkedAt - b.checkedAt,
  )
  const past = inOrder.filter(({ date }) => toDay(date) <= end)
  const last = past.at(-1)
  if (last === undefined) return null
  if (toDay(last.date) >= start) return last
  const [next] = inOrder.filter(({ date }) => toDay(date) > end)
  return next === undefined ? last : (inOrder.findLast(({ date }) => date === next.date) ?? null)
}

interface Terms {
  since: Day | null
  until: Day
  day: number
  /** A year, in hundredths of a percent. */
  rate: number
}
/** To the nearest paisa, a half of one up. */
const share = (whole: number, of: number) => Math.floor((2 * whole + of) / (2 * of))
/**
 * What a loan cost and costs, from the items that are its payment. What the last one says goes on
 * after it ended, as what is still owed costs no less without a payment.
 */
const termsOf = ({ rows }: Household, id: string): Terms[] =>
  (rows.items ?? [])
    .filter(({ label, toAccountId }) => label === "loan" && toAccountId === id)
    .sort((a, b) => toDay(a.startsOn) - toDay(b.startsOn))
    .map(({ startsOn, endsOn, rule, rateBps }, index, all) => ({
      since: toDay(startsOn),
      until: endsOn === null || index === all.length - 1 ? Infinity : toDay(endsOn),
      day: "day" in rule ? rule.day : 1,
      rate: rateBps ?? 0,
    }))

/** One day after the other, with the interest of each before what is paid on it. */
function loanAt(home: Household, checks: StoredCheck[], id: string, end: Day): number | null {
  const check = checkFor(
    checks.filter(({ date }) => toDay(date) <= end),
    { start: end, end },
  )
  if (check === null) return null
  const read = toDay(check.date)
  const entries = entriesOf(home).filter((entry) => !isIn(check, entry))
  const changeOn = (day: Day) =>
    entries
      .filter(({ date }) => toDay(date) === day)
      .reduce((sum, entry) => sum + changeIn(entry, id), 0)
  const terms = termsOf(home, id)
  let owed = -(check.amount + changeOn(read))
  let from = read
  for (let day = read + 1; day <= end; day++) {
    const now = terms.find(({ since, until }) => day >= (since ?? day) && day <= until)
    if (now !== undefined && (day === now.since || inMonth(day) === now.day)) {
      const yearly = Math.max(0, owed) * now.rate
      owed +=
        monthLater(from) === day
          ? share(yearly, 10_000 * 12)
          : share(yearly * (day - from), 10_000 * 365)
      from = day
    }
    owed -= changeOn(day)
  }
  return 0 - owed
}

/** What was there at the end of a month, for each account. */
function balanceAt(home: Household, account: StoredAccount, month: PlainMonth): number | null {
  const end = Math.min(month.end, toDay(home.today))
  const checks = (home.rows.balanceChecks ?? []).filter(({ accountId }) => accountId === account.id)
  if (account.behaviour === "loan") return loanAt(home, checks, account.id, end)
  const check = checkFor(checks, { start: month.start, end })
  if (check === null) return null
  return entriesOf(home).reduce((balance, entry) => {
    const isPast = toDay(entry.date) <= end
    if (isPast === isIn(check, entry)) return balance
    return balance + (isPast ? 1 : -1) * changeIn(entry, account.id)
  }, check.amount)
}

/** The last months, and what each account had before the first of them and at the end of each. */
export function plainHistory(home: Household, count: number) {
  const [before, ...months] = monthsUpTo(home, toDay(home.today), count + 1)
  if (before === undefined) throw new Error("a month was asked for")
  const since = knownSince(home)
  return {
    months: months.map((month) => {
      const { income, spending, toLoans } = totalsOf(home, month)
      return {
        ...{ start: toKey(month.start), end: toKey(month.end) },
        flows: month.end < since ? null : { income, spending, toLoans },
      }
    }),
    balances: (home.rows.accounts ?? []).map((account) => ({
      accountId: account.id,
      ends: [before, ...months].map((month) => balanceAt(home, account, month)),
    })),
  }
}

/**
 * What an account had at the end of some days. A day has the last figure that was read in its month,
 * as the end of a month has, so that both say the same.
 */
export function plainDays(home: Household, accountId: string, dates: readonly DateKey[]) {
  const account = home.rows.accounts?.find(({ id }) => id === accountId)
  if (account === undefined) throw new Error("an account that is not there")
  return dates.map((date) => {
    const [month] = monthsUpTo(home, toDay(date), 1)
    if (month === undefined) throw new Error("a month was asked for")
    return balanceAt(home, account, { start: month.start, end: toDay(date) })
  })
}

/** What was spent in a main category in each of the last months, on itself and inside it. */
export function plainCategory(home: Household, categoryId: string, count: number) {
  const { categories = [] } = home.rows
  const inside = categories
    .filter(({ id, parentId }) => id === categoryId || parentId === categoryId)
    .map(({ id }) => id)
  return monthsUpTo(home, toDay(home.today), count).map((month) => {
    const isKnown = month.end >= knownSince(home)
    const own = totalsOf(home, month).byCategory.find(({ id }) => id === categoryId)
    const entries = entriesOf(home).filter((entry) => {
      const day = dayFor(home, entry)
      return inside.includes(entry.categoryId ?? "") && day >= month.start && day <= month.end
    })
    return {
      ...{ start: toKey(month.start), end: toKey(month.end), entries: entries.length },
      amount: isKnown ? (own?.amount ?? 0) : null,
      parts: own?.parts ?? [],
      largestBill: own?.largestBill ?? 0,
    }
  })
}
