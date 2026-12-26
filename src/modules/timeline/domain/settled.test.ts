import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { item } from "../../../../tests/fixtures/timeline"
import { addDays, type DateKey, numberOf } from "@/shared/date"
import {
  type Item,
  isPastSettled,
  nextOpen,
  openOccurrences,
  type Settlement,
  settledState,
  stillHappens,
  type StoredSettlement,
} from "."

const start = "2024-01-31"
const oneDay = 86_400_000
const at = (day: DateKey) => numberOf(day) * oneDay
/** The internet bill of the 5th, since October. */
const internet = item({ id: "internet", startsOn: "2026-10-05" })

const settled = (
  date: DateKey,
  result: Settlement["result"],
  change: Partial<StoredSettlement> = {},
): StoredSettlement => ({
  id: date,
  version: 1,
  updatedAt: at(date),
  itemId: "internet",
  date,
  result,
  transactionId: result === "paid" ? `paid ${date}` : null,
  pastSettled: false,
  ...change,
})

describe("a date whose past is settled for good", () => {
  const october = settled("2026-10-05", "paid")
  const november = settled("2026-11-05", "skipped")
  const isPast = (date: DateKey, now: DateKey, ...settlements: StoredSettlement[]) =>
    isPastSettled(settledState(internet, settlements, now), date, at(now))

  it("is the first one of an item, and one after others that were settled", () => {
    expect(isPast("2026-10-05", "2026-10-05")).toBe(true)
    expect(isPast("2026-12-05", "2026-12-05", october, november)).toBe(true)
  })
  it("is not one with an open date before it", () => {
    expect(isPast("2026-12-05", "2026-12-05", october)).toBe(false)
    const reopened = settled("2026-11-05", "reopened")
    expect(isPast("2026-12-05", "2026-12-05", october, reopened)).toBe(false)
  })
  it("is not one after a date that Undo can still open", () => {
    const today = settled("2026-11-05", "paid", { updatedAt: at("2026-12-05") })
    expect(isPast("2026-12-05", "2026-12-05", october, today)).toBe(false)
  })
})

it("an item still happens while a date is ahead or waits for an answer", () => {
  const ended = { ...internet, endsOn: "2026-11-30" } as const
  const [october, november] = [settled("2026-10-05", "paid"), settled("2026-11-05", "paid")]
  expect(stillHappens({ item: internet, settlements: [october] }, "2026-12-25")).toBe(true)
  expect(stillHappens({ item: ended, settlements: [october] }, "2026-12-25")).toBe(true)
  expect(stillHappens({ item: ended, settlements: [october, november] }, "2026-12-25")).toBe(false)
})

it("an old date that was opened again is still found", () => {
  const settlements = [
    settled("2026-10-05", "reopened"),
    settled("2026-11-05", "paid", { pastSettled: true }),
  ]
  const state = settledState(internet, settlements, "2026-11-20")
  expect(openOccurrences(state, "2026-11-20", "2026-12-10").map(({ due }) => due)).toEqual([
    "2026-10-05",
    "2026-12-05",
  ])
})

const step = fc.record({
  /** Days since the step before. */
  days: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 9 }), fc.integer({ min: 10, max: 60 })),
  does: fc.constantFrom("pay", "pay", "pay", "skip", "open again", "undo"),
  which: fc.nat(20),
})
const rule: fc.Arbitrary<Item["rule"]> = fc.oneof(
  fc.constant({ repeats: "week", every: 2 } as const),
  fc.constant({ repeats: "month", every: 1, day: 31 } as const),
)

it("what is left out of a long past never changes an answer", async () => {
  await fc.assert(
    fc.property(rule, fc.array(step, { maxLength: 60, size: "max" }), (repeats, steps) => {
      const bill = item({ id: "internet", rule: repeats, startsOn: start })
      let all: readonly StoredSettlement[] = []
      let today: DateKey = start
      /** What Undo can still take back: everything of this day. */
      let done: { before: StoredSettlement | undefined; after: StoredSettlement }[] = []
      const put = (date: DateKey, row: StoredSettlement | undefined) => {
        all = [...all.filter((one) => one.date !== date), ...(row === undefined ? [] : [row])]
      }
      for (const { days, does, which } of steps) {
        today = addDays(today, days)
        if (days > 0) done = []
        const known = settledState(bill, all, today)
        const everything = { item: bill, settlements: all }
        const until = addDays(today, 40)
        expect(openOccurrences(known, today, until)).toEqual(
          openOccurrences(everything, today, until),
        )
        expect(nextOpen(known, today)).toBe(nextOpen(everything, today))
        expect(stillHappens(known, today)).toBe(true)

        if (does === "undo") {
          const undone = done[which % Math.max(1, done.length)]
          if (undone !== undefined && all.includes(undone.after)) {
            put(undone.after.date, undone.before)
          }
          continue
        }
        const open = openOccurrences(everything, today, until).map(({ due }) => due)
        const dates = does === "open again" ? all.map(({ date }) => date) : open
        const date = dates[which % Math.max(1, dates.length)]
        if (date === undefined) continue
        const result = does === "pay" ? "paid" : does === "skip" ? "skipped" : "reopened"
        const pastSettled = isPastSettled(known, date, at(today))
        const before = all.find((one) => one.date === date)
        const after = settled(date, result, { updatedAt: at(today), pastSettled })
        done.push({ before, after })
        put(date, after)
      }
    }),
    { numRuns: 150 },
  )
})
