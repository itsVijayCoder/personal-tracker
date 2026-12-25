import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { addDays, addMonths } from "@/shared/date"
import { item } from "../../../../tests/fixtures/timeline"
import { changeAhead, type Item, occurrences, type Rule } from "."

const monthly = (day: number, startsOn: Item["startsOn"], every = 1) =>
  item({ rule: { repeats: "month", every, day }, startsOn })

describe("an item happens", () => {
  it("once, on its day", () => {
    const once = item({ rule: { repeats: "once" }, startsOn: "2027-01-09" })
    expect(occurrences(once, "2026-12-25", "2027-12-31")).toEqual(["2027-01-09"])
    expect(occurrences(once, "2027-01-09", "2027-01-09")).toEqual(["2027-01-09"])
    expect(occurrences(once, "2027-01-10", "2027-12-31")).toEqual([])
    expect(occurrences(once, "2026-12-25", "2027-01-08")).toEqual([])
  })

  it("every week, and every second week, counted from its first day", () => {
    const weekly = (every: number) =>
      item({ rule: { repeats: "week", every }, startsOn: "2026-12-01" })
    expect(occurrences(weekly(1), "2026-12-22", "2027-01-05")).toEqual([
      "2026-12-22",
      "2026-12-29",
      "2027-01-05",
    ])
    expect(occurrences(weekly(2), "2026-12-22", "2027-01-15")).toEqual(["2026-12-29", "2027-01-12"])
  })

  it("monthly from 31 January on 28 February, then 31 March", () => {
    expect(occurrences(monthly(31, "2027-01-31"), "2027-01-01", "2027-04-30")).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
    ])
  })

  it("every 3 months, also asked for from the middle", () => {
    const quarterly = monthly(30, "2026-11-30", 3)
    expect(occurrences(quarterly, "2026-11-01", "2027-08-31")).toEqual([
      "2026-11-30",
      "2027-02-28",
      "2027-05-30",
      "2027-08-30",
    ])
    expect(occurrences(quarterly, "2027-03-01", "2027-06-01")).toEqual(["2027-05-30"])
  })

  it("yearly from 29 February on 28 February in other years", () => {
    const yearly = item({ rule: { repeats: "year", every: 1, day: 29 }, startsOn: "2028-02-29" })
    expect(occurrences(yearly, "2028-01-01", "2032-12-31")).toEqual([
      "2028-02-29",
      "2029-02-28",
      "2030-02-28",
      "2031-02-28",
      "2032-02-29",
    ])
  })

  it("every 2 years", () => {
    const rule = { repeats: "year", every: 2, day: 9 } as const
    const insurance = item({ rule, startsOn: "2027-01-09" })
    expect(occurrences(insurance, "2027-01-01", "2030-12-31")).toEqual(["2027-01-09", "2029-01-09"])
  })

  it("not before its first day, and not after its last", () => {
    const ended = item({ startsOn: "2026-10-05", endsOn: "2026-12-05" })
    expect(occurrences(ended, "2026-01-01", "2027-12-31")).toEqual([
      "2026-10-05",
      "2026-11-05",
      "2026-12-05",
    ])
  })

  it("on the same days ten years later", () => {
    const old = monthly(31, "2016-01-31")
    expect(occurrences(old, "2027-02-01", "2027-03-31")).toEqual(["2027-02-28", "2027-03-31"])
  })

  it("on the same days, whichever part of its life is asked for", async () => {
    const every = fc.integer({ min: 1, max: 7 })
    const day = fc.integer({ min: 1, max: 31 })
    const repeats = fc.constantFrom("month", "year")
    const rule = fc.oneof<fc.Arbitrary<Exclude<Rule, { repeats: "once" }>>[]>(
      fc.record({ repeats: fc.constant("week"), every }),
      fc.record({ repeats, every, day }),
    )
    const window = fc.record({ after: fc.nat(6000), length: fc.nat(1000), month: fc.nat(48) })
    await fc.assert(
      fc.property(rule, window, (rule, { after, length, month }) => {
        const meant = rule.repeats === "week" ? 1 : rule.day
        const life = item({ rule, startsOn: addMonths("2024-01-01", month, meant) })
        const from = addDays(life.startsOn, after)
        const to = addDays(from, length)
        const whole = occurrences(life, life.startsOn, to)
        expect(whole[0]).toBe(life.startsOn)
        expect(occurrences(life, from, to)).toEqual(whole.filter((date) => date >= from))
      }),
    )
  })

  it("refuses to repeat every 0 months", () => {
    expect(() => occurrences(monthly(5, "2026-06-05", 0), "2026-12-25", "2027-01-24")).toThrow(
      "whole number",
    )
  })
})

describe("a trial", () => {
  const music = (change: Partial<Item>) =>
    item({ rule: { repeats: "month", every: 1, day: 1 }, startsOn: "2027-01-01", ...change })

  it("is first charged on the day it ends, and repeats from there", () => {
    const trial = music({ trialEnds: "2027-01-14" })
    expect(occurrences(trial, "2026-12-25", "2027-03-31")).toEqual([
      "2027-01-14",
      "2027-02-14",
      "2027-03-14",
    ])
  })

  it("does not move a first charge that comes after it", () => {
    const trial = music({ trialEnds: "2026-12-31" })
    expect(occurrences(trial, "2026-12-25", "2027-02-28")).toEqual(["2027-01-01", "2027-02-01"])
  })
})

describe("an item changed ahead", () => {
  it("ends before its next date, and a new one starts there in the same series", () => {
    const rent = item()
    const { ended, started } = changeAhead(rent, "2027-01-05", "new", { amount: 23_000_00 })

    expect(occurrences(ended, "2026-11-01", "2027-12-31")).toEqual(["2026-11-05", "2026-12-05"])
    expect(ended).toMatchObject({ id: "rent", amount: 22_000_00, startsOn: "2026-06-05" })
    expect(occurrences(started, "2026-11-01", "2027-02-28")).toEqual(["2027-01-05", "2027-02-05"])
    expect(started).toMatchObject({ id: "new", seriesId: "rent", amount: 23_000_00 })
  })

  it("can move to another day", () => {
    const rule = { repeats: "month", every: 1, day: 10 } as const
    const { started } = changeAhead(item(), "2027-01-05", "new", { rule, startsOn: "2027-01-10" })
    expect(occurrences(started, "2026-12-25", "2027-02-28")).toEqual(["2027-01-10", "2027-02-10"])
  })

  it("stays on the 31st when it changes in February", () => {
    const { started } = changeAhead(monthly(31, "2027-01-31"), "2027-02-28", "new", { amount: 1 })
    expect(occurrences(started, "2027-02-01", "2027-03-31")).toEqual(["2027-02-28", "2027-03-31"])
  })

  it("never happens in its old form when it changes from its first date", () => {
    const { ended } = changeAhead(item({ startsOn: "2027-01-05" }), "2027-01-05", "new", {})
    expect(occurrences(ended, "2026-01-01", "2028-12-31")).toEqual([])
  })
})
