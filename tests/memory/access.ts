import type { AccessStore } from "../../src/modules/access/application"
import {
  days,
  type Device,
  type Grant,
  LIMITS,
  type Owner,
  type Passkey,
  type Pin,
  type RecoveryCode,
} from "../../src/modules/access/domain"
import type { StoredSettings } from "../../src/modules/settings/domain"
import type { memoryStore } from "./store"

interface AccessRows {
  settings: StoredSettings
  owner: Owner
  passkeys: Passkey
  devices: Device
  grants: Grant
  pins: Pin
  recoveryCodes: RecoveryCode
}
type Store = ReturnType<typeof memoryStore<AccessRows>>

export const memoryAccessStore = (store: Store): AccessStore => ({
  async countTry(deviceId) {
    let left = 0
    const allowed = await store.updateAlone("devices", deviceId, (device) => {
      if (device.wrongPins >= LIMITS.pinTries) return null
      left = LIMITS.pinTries - device.wrongPins - 1
      return { ...device, wrongPins: device.wrongPins + 1 }
    })
    return { allowed, left }
  },
  unlockWithPin: (deviceId, pinHash, now) =>
    store.updateAlone("devices", deviceId, (device) =>
      store.rows("pins").some(({ hash }) => hash === pinHash)
        ? {
            ...device,
            unlockedAt: now,
            lastTouchAt: now,
            lastReportAt: now,
            wrongPins: 0,
            expiresAt: now + days(LIMITS.sessionDays),
          }
        : null,
    ),
  async lock(deviceId) {
    await store.updateAlone("devices", deviceId, (device) => ({ ...device, unlockedAt: null }))
  },
  reportTouch: (deviceId, { touch, report }, stillUnlockedSince) =>
    store.updateAlone("devices", deviceId, (device) =>
      touch < 0 || touch > report || device.unlockedAt !== stillUnlockedSince
        ? null
        : {
            ...device,
            lastTouchAt: Math.max(device.lastTouchAt, touch),
            lastReportAt: Math.max(device.lastReportAt, report),
          },
    ),
})
