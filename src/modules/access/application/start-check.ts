import type { UseCase } from "@/shared/use-case"
import type { UseOptions } from "../domain"
import { makeChallenge } from "./challenges"
import { deviceOf } from "./device-of"
import type { AccessReader, PasskeyChecker, Secrets } from "./ports"

/**
 * Starts a passkey check on a device that is signed in. It names the passkeys of the owner, so that
 * the phone asks for the finger and not which one to use.
 */
export const makeStartCheck =
  (
    ports: {
      access: Pick<AccessReader, "passkeys">
      passkeys: Pick<PasskeyChecker, "startUse">
      secrets: Pick<Secrets, "hmac" | "random">
    },
    purpose: "unlock" | "fresh",
  ): UseCase<unknown, UseOptions> =>
  async (_input, context) => {
    const made = { purpose, deviceId: deviceOf(context) }
    const challenge = await makeChallenge(ports.secrets, made, context.now)
    return ports.passkeys.startUse(challenge, await ports.access.passkeys())
  }
