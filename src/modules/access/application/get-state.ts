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
    if ((owner?.codesSavedAt ?? null) === null) return { is: "unlocked", missing: "codes" }
    const { trackingSince, setUpNext } = settings
    return { is: "unlocked", missing: trackingSince === null ? setUpNext : null }
  }
