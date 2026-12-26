import { readSettings } from "@/modules/settings/domain"
import type { UseCase } from "@/shared/use-case"
import { type AccessState, isLocked, LIMITS } from "../domain"
import type { AccessReader } from "./ports"

/** What the page asks first, to know whether to show the app, the lock, sign-in or set-up. */
export const makeGetState =
  (ports: { access: Pick<AccessReader, "door"> }): UseCase<unknown, AccessState> =>
  async (_input, { deviceId, now }) => {
    const { device, owner, hasPin, settings } = await ports.access.door(deviceId)
    if (device === null) return { is: "signed_out", setUpOpen: owner === null }
    const { lockAfter, fingerprintFirst } = readSettings(settings)
    if (isLocked(device, lockAfter, now)) {
      const pinTriesLeft = hasPin ? LIMITS.pinTries - device.wrongPins : null
      return { is: "locked", pinTriesLeft, fingerprintFirst }
    }
    if (!hasPin) return { is: "unlocked", missing: "pin" }
    return { is: "unlocked", missing: (owner?.codesSavedAt ?? null) === null ? "codes" : null }
  }
