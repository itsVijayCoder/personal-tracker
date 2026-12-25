import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import type { UseOptions } from "../domain"
import { makeChallenge } from "./challenges"
import type { PasskeyChecker, Secrets } from "./ports"

/** Asks for any passkey of this app. A stranger may ask too, so nothing is read or stored. */
export const makeStartSignIn =
  (ports: {
    passkeys: Pick<PasskeyChecker, "startUse">
    secrets: Secrets
  }): UseCase<unknown, UseOptions> =>
  async (_input, { deviceId, now }) => {
    // It would get a second row in the list of devices, and the first could never be used again.
    if (deviceId !== null) throw new AppError("rule", "This device is signed in already.")
    const challenge = await makeChallenge(ports.secrets, { purpose: "sign-in", deviceId }, now)
    return ports.passkeys.startUse(challenge, [])
  }
