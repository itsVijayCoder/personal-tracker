import { and, eq, exists, lt, sql } from "drizzle-orm"
import type { Database } from "@/platform/database/open"
import { devices, pins } from "@/platform/database/schema/access"
import type { AccessStore } from "../application"
import { days, LIMITS } from "../domain"

export function makeAccessStore(database: Database): AccessStore {
  return {
    async countTry(deviceId) {
      const [counted] = await database
        .update(devices)
        .set({ wrongPins: sql`${devices.wrongPins} + 1` })
        .where(and(eq(devices.id, deviceId), lt(devices.wrongPins, LIMITS.pinTries)))
        .returning({ wrongPins: devices.wrongPins })
      return counted === undefined
        ? { allowed: false, left: 0 }
        : { allowed: true, left: LIMITS.pinTries - counted.wrongPins }
    },

    async unlockWithPin(deviceId, pinHash, now) {
      const stillThePin = database.select({ id: pins.id }).from(pins).where(eq(pins.hash, pinHash))
      const opened = await database
        .update(devices)
        .set({
          unlockedAt: now,
          lastTouchAt: now,
          lastReportAt: now,
          wrongPins: 0,
          expiresAt: now + days(LIMITS.sessionDays),
        })
        .where(and(eq(devices.id, deviceId), exists(stillThePin)))
        .returning({ id: devices.id })
      return opened.length > 0
    },

    async lock(deviceId) {
      await database.update(devices).set({ unlockedAt: null }).where(eq(devices.id, deviceId))
    },

    async reportTouch(deviceId, { touch, report }, stillUnlockedSince) {
      if (touch < 0 || touch > report) return false
      const moved = await database
        .update(devices)
        .set({
          lastTouchAt: sql`max(${devices.lastTouchAt}, ${touch})`,
          lastReportAt: sql`max(${devices.lastReportAt}, ${report})`,
        })
        // Never true for a locked device: nothing equals NULL.
        .where(and(eq(devices.id, deviceId), eq(devices.unlockedAt, stillUnlockedSince)))
        .returning({ id: devices.id })
      return moved.length > 0
    },
  }
}
