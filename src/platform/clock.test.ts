import { expect, it } from "vitest"
import { clockFor } from "./clock"

const fixed = "2026-12-25T00:00:00Z"

it("stands still in a test", () => {
  const clock = clockFor({ ENVIRONMENT: "test", FIXED_NOW: fixed })
  expect(clock.now()).toBe(Date.UTC(2026, 11, 25))
})

it("cannot be stopped in production", () => {
  const clock = clockFor({ ENVIRONMENT: "production", FIXED_NOW: "2000-01-01T00:00:00Z" })
  expect(clock.now()).toBeGreaterThan(Date.UTC(2026, 0, 1))
})
