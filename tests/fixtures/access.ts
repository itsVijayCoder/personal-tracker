import type { Device, Grant, Pin } from "../../src/modules/access/domain"

/** A device that is signed in and locked, with what a test wants to be different. */
export const deviceRow = (id: string, different: Partial<Device> = {}): Device => ({
  id,
  version: 1,
  updatedAt: 1,
  tokenHash: `hash of ${id}`,
  name: `Ravi's ${id}`,
  expiresAt: Number.MAX_SAFE_INTEGER,
  unlockedAt: null,
  lastTouchAt: 0,
  lastReportAt: 0,
  wrongPins: 0,
  ...different,
})

export const pinRow = (different: Partial<Pin> = {}): Pin => ({
  id: "pins",
  version: 1,
  updatedAt: 1,
  hash: "",
  salt: "",
  ...different,
})

export const grantRow = (different: Partial<Grant> = {}): Grant => ({
  id: "grant",
  version: 1,
  updatedAt: 1,
  tokenHash: "hash of the grant",
  kind: "set-up",
  deviceId: null,
  recoveryCodeId: null,
  expiresAt: Number.MAX_SAFE_INTEGER,
  ...different,
})
