import type { SettingsReader } from "@/modules/settings/application"
import type { UseCase } from "@/shared/use-case"
import { type AccessState, isLocked } from "../domain"
import type { AccessReader } from "./ports"

/** What the page asks first, to know whether to show the app, the lock, sign-in or set-up. */
export const makeGetState =
  (ports: {
    access: Pick<AccessReader, "hasOwner" | "device">
    settings: SettingsReader
  }): UseCase<unknown, AccessState> =>
  async (_input, { deviceId, now }) => {
    const device = deviceId === null ? null : await ports.access.device(deviceId)
    if (device === null) return { is: "signed_out", setUpOpen: !(await ports.access.hasOwner()) }
    const { lockAfter } = await ports.settings.row()
    return { is: isLocked(device, lockAfter, now) ? "locked" : "unlocked" }
  }
