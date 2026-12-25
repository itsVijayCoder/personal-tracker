import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import type { Done } from "../domain"
import { deviceOf } from "./device-of"
import type { AccessReader, AccessStore } from "./ports"

/**
 * Keeps an open device open. The page says how long ago the last touch was, and the server counts
 * back from its own clock, because the clock of a phone can be wrong.
 */
export const makeReportTouch =
  (ports: {
    access: Pick<AccessReader, "device">
    store: Pick<AccessStore, "reportTouch">
  }): UseCase<{ sinceTouch: number }, Done> =>
  async ({ sinceTouch }, context) => {
    const { now } = context
    const device = await ports.access.device(deviceOf(context))
    const since = device?.unlockedAt ?? null
    const isStillOpen =
      device !== null &&
      since !== null &&
      (await ports.store.reportTouch(device.id, { touch: now - sinceTouch, report: now }, since))
    if (!isStillOpen) throw new AppError("locked", "The app is locked.")
    return { ok: true }
  }
