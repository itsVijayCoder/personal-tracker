import * as fc from "fast-check"
import { expect, it } from "vitest"
import { barPath, heightsBetween, slotsOf } from "./chart-scale"

const phone = { width: 390, height: 150 }
const paise = fc.integer({ min: -9_99_99_99_999_00, max: 9_99_99_99_999_00 })

it("keeps every value and zero between the foot and the top", async () => {
  await fc.assert(
    fc.property(fc.array(paise, { maxLength: 31 }), (values) => {
      const height = heightsBetween(values, { foot: 124, top: 14 })
      for (const value of [0, ...values]) {
        expect(height(value)).toBeGreaterThanOrEqual(14 - 1e-6)
        expect(height(value)).toBeLessThanOrEqual(124 + 1e-6)
      }
    }),
  )
})

it("stands on the foot when there is nothing at all", () => {
  expect(heightsBetween([], { foot: 124, top: 14 })(0)).toBe(124)
  expect(heightsBetween([0, 0], { foot: 124, top: 14 })(0)).toBe(124)
})

it("finds the slot of a finger again, and the nearest one beside the chart", async () => {
  await fc.assert(
    fc.property(fc.integer({ min: 1, max: 31 }), (count) => {
      const slots = slotsOf(count, phone)
      for (let at = 0; at < count; at++) expect(slots.under(slots.middle(at))).toBe(at)
      expect([slots.under(-50), slots.under(999)]).toEqual([0, count - 1])
    }),
  )
})

it("draws a bar with a round top, also one that is lower than its corners", () => {
  expect(barPath({ middle: 50, width: 10, foot: 100, height: 40 })).toBe(
    "M45 100V64q0-4 4-4h2q4 0 4 4V100z",
  )
  expect(barPath({ middle: 50, width: 10, foot: 100, height: 2 })).toBe(
    "M45 100V100q0-2 2-2h6q2 0 2 2V100z",
  )
})
