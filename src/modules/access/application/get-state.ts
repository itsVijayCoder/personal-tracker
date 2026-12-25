import type { SettingsReader } from "@/modules/settings/application"
import { readSettings } from "@/modules/settings/domain"
import type { UseCase } from "@/shared/use-case"
import { type AccessState, isLocked, LIMITS } from "../domain"
import type { AccessReader } from "./ports"

/** What the page asks first, to know whether to show the app, the lock, sign-in or set-up. */
export const makeGetState =
  (ports: {
    access: Pick<AccessReader, "owner" | "device" | "pin">
    settings: SettingsReader
  }): UseCase<unknown, AccessState> =>
  async (_input, { deviceId, now }) => {
    const device = deviceId === null ? null : await ports.access.device(deviceId)
    const owner = await ports.access.owner()
    if (device === null) return { is: "signed_out", setUpOpen: owner === null }
    const { lockAfter, fingerprintFirst } = readSettings(await ports.settings.row())
    const hasPin = (await ports.access.pin()) !== null
    if (isLocked(device, lockAfter, now)) {
      const pinTriesLeft = hasPin ? LIMITS.pinTries - device.wrongPins : null
      return { is: "locked", pinTriesLeft, fingerprintFirst }
    }
    if (!hasPin) return { is: "unlocked", missing: "pin" }
    return { is: "unlocked", missing: (owner?.codesSavedAt ?? null) === null ? "codes" : null }
  }
