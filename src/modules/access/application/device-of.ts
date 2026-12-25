import { invariant } from "@/shared/invariant"
import type { Context } from "@/shared/use-case"

/** The device of a request that was let in as one. */
export function deviceOf({ deviceId }: Pick<Context, "deviceId">): string {
  invariant(deviceId !== null, "a request of a device without a device")
  return deviceId
}
