import { describe, expect, it } from "vitest"
import { isLocked, lockAfterChoices } from "."

const now = Date.UTC(2026, 11, 25, 3, 30)
const second = 1000
const minute = 60 * second

/** A device by how long ago it was unlocked, touched and heard of. */
const device = (unlocked: number | null, touched: number, reported: number) => ({
  unlockedAt: unlocked === null ? null : now - unlocked,
  lastTouchAt: now - touched,
  lastReportAt: now - reported,
})

describe("a device", () => {
  it.each(lockAfterChoices)("is open when it was unlocked just now, with %i", (lockAfter) => {
    expect(isLocked(device(0, 0, 0), lockAfter, now)).toBe(false)
  })

  it.each(lockAfterChoices)("locks after five minutes without a touch, with %i", (lockAfter) => {
    const touched = (ago: number) => device(20 * minute, ago, 10 * second)
    expect(isLocked(touched(5 * minute - second), lockAfter, now)).toBe(false)
    expect(isLocked(touched(5 * minute - 1), lockAfter, now)).toBe(false)
    expect(isLocked(touched(5 * minute), lockAfter, now)).toBe(true)
  })

  it.each([
    [1, 59 * second, false],
    [1, 60 * second, true],
    // The phone may not manage to say goodbye, so "at once" is a minute here.
    [0, 59 * second, false],
    [0, 60 * second, true],
    [2, 2 * minute - 1, false],
    [2, 2 * minute, true],
    [5, 5 * minute - second, false],
    [5, 5 * minute, true],
  ] as const)("with %i is, after %i ms without a report, locked: %s", (lockAfter, ago, locked) => {
    expect(isLocked(device(20 * minute, 0, ago), lockAfter, now)).toBe(locked)
  })

  it("is locked when it was never unlocked, however lively it is", () => {
    expect(isLocked(device(null, 0, 0), 5, now)).toBe(true)
  })
})
