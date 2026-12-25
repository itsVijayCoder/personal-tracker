import type { UseCase } from "@/shared/use-case"
import type { UseOptions } from "../domain"
import { makeChallenge } from "./challenges"
import { deviceOf } from "./device-of"
import type { AccessReader, PasskeyChecker, Secrets } from "./ports"

/** Names the passkeys of the owner, so that the phone asks for the finger and not which one to use. */
export const makeStartUnlock =
  (ports: {
    access: Pick<AccessReader, "passkeys">
    passkeys: Pick<PasskeyChecker, "startUse">
    secrets: Pick<Secrets, "hmac" | "random">
  }): UseCase<unknown, UseOptions> =>
  async (_input, context) => {
    const made = { purpose: "unlock", deviceId: deviceOf(context) } as const
    const challenge = await makeChallenge(ports.secrets, made, context.now)
    return ports.passkeys.startUse(challenge, await ports.access.passkeys())
  }
