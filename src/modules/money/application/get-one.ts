import type * as z from "zod"
import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import {
  type AccountView,
  addsToCategory,
  balancesByDay,
  behaviourOf,
  type categoryAsked,
  type CategoryView,
  countsAfter,
  loanBalances,
  manyEntries,
  monthsOfOne,
  stepsIn,
  largestBill,
} from "../domain"
import { earlier, type MonthPorts, readCalendar } from "./calendar"
import { withGuesses } from "./cards"
import { addedTo, guessesIn } from "./get-months"
import { accountStates } from "./listed"
import { entryOf } from "./rows"

/** One of your accounts, closed ones too, on each day of the last months. */
export const makeGetAccount =
  (ports: MonthPorts<"account">): UseCase<{ id: string }, AccountView> =>
  async ({ id }, { today }) => {
    const { lastMonths } = await readCalendar(ports)
    const [before, ...months] = lastMonths(today, monthsOfOne)
    const from = before?.start ?? today
    const rows = await ports.money.account({ id, from, before: before?.end ?? today, today })
    const { checks, sinceChecks, loanEntries } = rows
    const { stored, steps } = withGuesses(rows.stored, today)
    const state = accountStates(stored, today).find((one) => one.account.id === id)
    if (state?.account.holder !== "me") {
      throw new AppError("not_found", "This account is not there.")
    }

    const { account, balance } = state
    const days = () => {
      if (behaviourOf(account.behaviour).addsInterest) {
        // Its interest rests on each day, so only those are worked out on which something happened.
        const known = [...months.map(({ end }) => earlier(end, today)), before?.end ?? today]
        const moved = [...loanEntries, ...checks].map(({ date }) => date)
        const on = [...new Set([...known, ...moved])].filter((date) => date <= today).sort()
        const each = on.map((date) => ({ start: date, end: date }))
        const ends = loanBalances(account, checks, loanEntries.map(entryOf), each)
        return on.map((date, at) => ({ date, amount: ends[at] ?? null }))
      }
      const added = addedTo(id)
      const guessed = guessesIn(steps)
      const sums = Map.groupBy(rows.sums, ({ date }) => date)
      const inChecks = Map.groupBy(sinceChecks, ({ checkId }) => checkId)
      const spans = [...(before ? [before] : []), ...months]
      return balancesByDay(
        balance,
        checks,
        spans.map(({ start, end }) => ({ start, end: earlier(end, today) })),
        {
          onDay: (date) => added(sums.get(date)) + guessed(id, (entry) => entry.date === date),
          since: (check) =>
            added(inChecks.get(check.id)) +
            guessed(id, (entry) => entry.date <= check.date && countsAfter(check, entry)),
        },
      )
    }
    const isWanted = ({ date }: { date: DateKey }) => date >= (before?.end ?? today)
    return {
      ...{ today, months, entries: Math.min(rows.entries, manyEntries) },
      balances: stepsIn(days().filter(isWanted)),
    }
  }

/** What a main category came to in each of the last months. */
export const makeGetCategory =
  (ports: MonthPorts<"category">): UseCase<z.output<typeof categoryAsked>, CategoryView> =>
  async ({ id, month: asked }, { today }) => {
    const { lastMonths, knownSince } = await readCalendar(ports)
    const latest = lastMonths(today, monthsOfOne - 1)
    const [oldest] = latest
    const isOlder = asked !== undefined && oldest !== undefined && asked < oldest.start
    const months = isOlder ? lastMonths(asked, monthsOfOne - 1) : latest
    const { categoryId, sums } = await ports.money.category({ id, months, today })
    if (categoryId === null) throw new AppError("not_found", "This category is not there.")
    return {
      ...{ today, categoryId },
      months: months.map((month, at) => {
        const own = sums.filter(({ place, due }) =>
          due === null ? place === at : due >= month.start && due <= month.end,
        )
        // What was lent for lunch is in the list of Food, and was not spent.
        const counted = own.filter((sum) => addsToCategory(sum) !== 0)
        const parts = [...Map.groupBy(counted, (sum) => sum.categoryId)]
          .map(([part, some]) => ({
            id: part,
            amount: some.reduce((sum, one) => sum + addsToCategory(one), 0),
          }))
          .sort((a, b) => b.amount - a.amount)
        const isKnown = knownSince !== null && month.end >= knownSince
        return {
          ...month,
          amount: isKnown ? parts.reduce((sum, { amount }) => sum + amount, 0) : null,
          parts,
          largestBill: largestBill(
            counted.map((sum) => ({ itemId: sum.itemId, amount: addsToCategory(sum) })),
          ),
          entries: own.reduce((sum, { entries }) => sum + entries, 0),
        }
      }),
    }
  }
