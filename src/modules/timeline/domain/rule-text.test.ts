import { expect, it } from "vitest"
import { repeatOf, ruleFor } from "./rule-text"

it("a rule is counted from the day that somebody chooses", () => {
  expect(ruleFor(null, "2027-01-05")).toEqual({ repeats: "once" })
  expect(ruleFor({ unit: "week", every: 2 }, "2027-01-05")).toEqual({ repeats: "week", every: 2 })
  expect(ruleFor({ unit: "year", every: 1 }, "2027-01-05")).toEqual({
    ...{ repeats: "year", every: 1, day: 5 },
  })
})

it("the 31st stays the 31st when a change begins in a short month", () => {
  const before = { repeats: "month", every: 1, day: 31 } as const
  expect(ruleFor({ unit: "month", every: 1 }, "2027-02-28", before)).toEqual(before)
  expect(ruleFor({ unit: "month", every: 1 }, "2027-02-27", before)).toMatchObject({ day: 27 })
})

it("a rule is read back as it was chosen", () => {
  expect(repeatOf({ repeats: "once" })).toBeNull()
  expect(repeatOf({ repeats: "month", every: 3, day: 5 })).toEqual({ unit: "month", every: 3 })
})
