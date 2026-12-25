import { days, LIMITS, minutes } from "./limits"
import type { Device } from "./stored"

export type DeviceTimes = Pick<Device, "unlockedAt" | "lastTouchAt" | "lastReportAt">

/** What a sign-in or an unlock sets, whichever way it came about. */
export const openedAt = (now: number) => ({
  unlockedAt: now,
  lastTouchAt: now,
  lastReportAt: now,
  wrongPins: 0,
  expiresAt: now + days(LIMITS.sessionDays),
})

/** How many minutes away lock the app. 0 is "at once". */
export const lockAfterChoices = [0, 1, 2, 5] as const
export type LockAfter = (typeof lockAfterChoices)[number]

/**
 * All times are the server's own: a phone says how long ago something was, never when.
 *
 * "At once" is a minute here. The phone asks for the lock when it is left, and this is the limit in
 * case that never arrives.
 */
export function isLocked(device: DeviceTimes, lockAfter: LockAfter, now: number): boolean {
  if (device.unlockedAt === null) return true
  return (
    now - device.lastTouchAt >= minutes(LIMITS.idleMinutes) ||
    now - device.lastReportAt >= minutes(Math.max(1, lockAfter))
  )
}
