import * as fc from "fast-check"
import { expect, it } from "vitest"
import { dayAt, heights, steppedLine, xOf } from "./horizon-line"

const phone = { width: 390, height: 250 }

it("has today at the left and day 30 at the right, and finds the day of a finger again", () => {
  expect([0, 15, 30].map((day) => xOf(day, phone, 30))).toEqual([22, 195, 368])
  for (const day of [0, 7, 30]) expect(dayAt(xOf(day, phone, 30), phone, 30)).toBeCloseTo(day)
  expect([dayAt(-50, phone, 30), dayAt(999, phone, 30)]).toEqual([0, 30])
})

it("keeps every value inside, from −₹5,000 to ₹9,00,000", async () => {
  const values = [-5_000_00, 0, 9_00_000_00]
  const top = heights(values, phone)
  expect(values.map(top)).toEqual([188, expect.closeTo(187.18), 40])
  const paise = fc.integer({ min: -9_99_99_99_999_00, max: 9_99_99_99_999_00 })
  await fc.assert(
    fc.property(fc.array(paise, { minLength: 1, maxLength: 31 }), (many) => {
      const place = heights(many, phone)
      for (const value of [0, ...many]) {
        expect(place(value)).toBeGreaterThanOrEqual(40 - 1e-6)
        expect(place(value)).toBeLessThanOrEqual(188 + 1e-6)
      }
    }),
  )
})

it("stands on the ground when there is nothing at all", () => {
  expect(heights([0, 0], phone)(0)).toBe(188)
})

it("draws steps with round corners, and a flat line without one", () => {
  expect(steppedLine([100, 100, 100], phone)).toBe("M0 100H390")
  expect(steppedLine([100, 60, 60], { width: 144, height: 250 })).toBe(
    "M0 100H65Q72 100 72 93V67Q72 60 79 60H144",
  )
  // A step of 2 px has no room for a corner of 7.
  expect(steppedLine([100, 102, 102], { width: 144, height: 250 })).toBe(
    "M0 100H71Q72 100 72 101V101Q72 102 73 102H144",
  )
})
