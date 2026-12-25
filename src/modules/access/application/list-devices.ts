import type { UseCase } from "@/shared/use-case"
import { current, type DeviceInList } from "../domain"
import { deviceOf } from "./device-of"
import type { AccessReader } from "./ports"

/** The devices that are signed in, the one that was used last on top. */
export const makeListDevices =
  (ports: { access: Pick<AccessReader, "devices"> }): UseCase<unknown, DeviceInList[]> =>
  async (_input, context) => {
    const asks = deviceOf(context)
    return (await ports.access.devices())
      .filter((device) => current({ device, grant: null }, context.now).device !== null)
      .map(({ id, name, lastReportAt }) => ({
        id,
        name,
        lastUsedAt: lastReportAt,
        current: id === asks,
      }))
      .sort((one, other) => other.lastUsedAt - one.lastUsedAt)
  }
