import { describe, expect, it } from "vitest"
import { newId } from "@/shared/id"
import { mondayOf, useInput, usesIn } from "./uses"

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
