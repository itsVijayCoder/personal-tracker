import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import type { Done } from "../domain"
import { deviceOf } from "./device-of"
import { hashPin } from "./hash-pin"
import type { AccessReader, AccessStore, Secrets } from "./ports"
import type { WithTokens } from "./tokens"

const triesLeft = (left: number) => `${left} ${left === 1 ? "try" : "tries"} left`

/**
 * Counts the try before it compares, so that guesses sent together get no extra ones. It never
 * commits and so never answers `busy`: one MPIN entered is one try.
 *
 * `detail.left` comes with every answer to a try that did not unlock, and with no other.
 */
export const makeUnlockWithPin =
  (ports: {
    access: Pick<AccessReader, "pin">
    store: Pick<AccessStore, "countTry" | "unlockWithPin">
    secrets: Pick<Secrets, "hmac" | "same">
  }): UseCase<{ pin: string }, WithTokens<Done>> =>
  async ({ pin }, context) => {
    const { access, store, secrets } = ports
    const deviceId = deviceOf(context)
    const stored = await access.pin()
    if (stored === null) throw new AppError("rule", "There is no MPIN yet. Use your fingerprint.")

    const { allowed, left } = await store.countTry(deviceId)
    const detail = { left: String(left) }
    if (!allowed) throw new AppError("too_many", "The MPIN is off. Use your fingerprint.", detail)

    if (!secrets.same(await hashPin(secrets, { pin, salt: stored.salt }), stored.hash)) {
      throw new AppError("rule", `Wrong MPIN. ${triesLeft(left)}.`, detail)
    }
    if (!(await store.unlockWithPin(deviceId, stored.hash, context.now))) {
      throw new AppError("conflict", "The MPIN was changed just now. Try again.", detail)
    }
    return { answer: { ok: true }, session: "renew" }
  }
