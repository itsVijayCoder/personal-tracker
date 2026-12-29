import { describe, expect, it } from "vitest"
import type { DateKey } from "@/shared/date"
import { newId } from "@/shared/id"
import { costPerUse, mondayOf, useInput, usesIn, usesLately } from "./uses"

describe("mondayOf", () => {
  it.each([
    ["2026-12-21", "2026-12-21"],
    ["2026-12-25", "2026-12-21"],
    ["2026-12-27", "2026-12-21"],
    ["2026-12-28", "2026-12-28"],
    ["2027-01-01", "2026-12-28"],
    ["2020-03-01", "2020-02-24"],
  ] as const)("the week of %s begins on %s", (date, monday) => {
    expect(mondayOf(date)).toBe(monday)
  })
})

describe("usesIn", () => {
  const uses = [{ weekOf: "2026-12-21", count: 3, version: 2 }] as const

  it("finds the count of the week that a day is in", () => {
    expect(usesIn(uses, "2026-12-27")).toEqual(uses[0])
  })

  it("starts a week that nobody has counted at nothing", () => {
    expect(usesIn(uses, "2026-12-28")).toEqual({ weekOf: "2026-12-28", count: 0, version: 0 })
  })
})

it("a week is sent by its Monday", () => {
  const input = { itemId: newId(), weekOf: "2026-12-21", count: 1, version: 0 }
  expect(useInput.safeParse(input).success).toBe(true)
  expect(useInput.safeParse({ ...input, weekOf: "2026-12-22" }).success).toBe(false)
  expect(useInput.safeParse({ ...input, count: -1 }).success).toBe(false)
})

describe("uses lately", () => {
  /* Friday 25 December 2026. The last finished week is that of 14 December. */
  const today = "2026-12-25"
  const week = (weekOf: DateKey, count: number) => ({ weekOf, count, version: 1 })
  const known = [week("2026-11-23", 2), week("2026-11-30", 1), week("2026-12-14", 3)]

  it("scales the known ones of the last four finished weeks up to four", () => {
    expect(usesLately(known, today)).toBe(8)
  })

  it("adds this week as it is, and no older one", () => {
    expect(usesLately([...known, week("2026-12-21", 1)], today)).toBe(9)
    expect(usesLately([...known, week("2026-11-16", 9)], today)).toBe(8)
  })

  it("is not known until three of the four are", () => {
    expect(usesLately(known.slice(1), today)).toBeNull()
    expect(usesLately([...known.slice(1), week("2026-12-21", 5)], today)).toBeNull()
    expect(usesLately([], today)).toBeNull()
  })

  it("knows a week in which it was not used", () => {
    const never = ["2026-11-30", "2026-12-07", "2026-12-14"] as const
    expect(
      usesLately(
        never.map((monday) => week(monday, 0)),
        today,
      ),
    ).toBe(0)
  })

  it("rounds what it scaled up", () => {
    const some = [week("2026-11-30", 1), week("2026-12-07", 0), week("2026-12-14", 1)]
    // 2 in three weeks are 2.67 in four.
    expect(usesLately(some, today)).toBe(3)
  })
})

describe("the cost of a use", () => {
  const monthly = { repeats: "month", every: 1, day: 5 } as const

  it("is the price of a month over the uses lately", () => {
    expect(costPerUse({ amount: 1_500_00, rule: monthly }, 9)).toBe(167_00)
    const yearly = { repeats: "year", every: 1, day: 5 } as const
    expect(costPerUse({ amount: 1_200_00, rule: yearly }, 4)).toBe(25_00)
  })

  it("is said in paise below a rupee, and never nothing for something that costs", () => {
    const yearly = { repeats: "year", every: 1, day: 5 } as const
    // ₹8.25 a month over 28.
    expect(costPerUse({ amount: 99_00, rule: yearly }, 28)).toBe(29)
    expect(costPerUse({ amount: 10_00, rule: monthly }, 60)).toBe(17)
    expect(costPerUse({ amount: 1_00, rule: yearly }, 40)).toBe(1)
  })

  it("is not there for what is paid once, as no month has a price then", () => {
    expect(costPerUse({ amount: 999_00, rule: { repeats: "once" } }, 12)).toBeNull()
  })

  it("is not there without a use", () => {
    expect(costPerUse({ amount: 1_500_00, rule: monthly }, 0)).toBeNull()
    expect(costPerUse({ amount: 1_500_00, rule: monthly }, null)).toBeNull()
  })
})
