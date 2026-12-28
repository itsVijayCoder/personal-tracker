import { expect, it } from "vitest"
import { spentByDay } from "./home"

it("has a sum for each of the last seven days, today last", () => {
  const sums = [
    { date: "2026-12-19", kind: "out", amount: 100_00 },
    { date: "2026-12-25", kind: "out", amount: 570_00 },
    { date: "2026-12-25", kind: "back", amount: 70_00 },
  ] as const
  expect(spentByDay(sums, "2026-12-25")).toEqual([100_00, 0, 0, 0, 0, 0, 500_00])
})

it("is below zero on a day on which more came back", () => {
  const sums = [{ date: "2026-12-24", kind: "back", amount: 400_00 }] as const
  expect(spentByDay(sums, "2026-12-25").at(-2)).toBe(-400_00)
})
