import type { Committer } from "@/shared/commit"
import type { UseCase } from "@/shared/use-case"
import type { Device, Done, Passkey, UseAnswer } from "../domain"
import { checkPasskey, type PasskeyPorts } from "./check-passkey"
import { newDevice } from "./rows"
import { makeToken, type WithTokens } from "./tokens"

/** A passkey signs in a new device, which is open from then on. */
export const makeFinishSignIn =
  (
    ports: PasskeyPorts & { commit: Committer<{ passkeys: Passkey; devices: Device }> },
  ): UseCase<{ answer: UseAnswer; name: string }, WithTokens<Done>> =>
  async ({ answer, name }, context) => {
    const { once, change } = await checkPasskey(ports, answer, "sign-in", context)
    const { token, tokenHash } = await makeToken(ports.secrets)
    await ports.commit.commit(
      [change, { op: "insert", table: "devices", row: newDevice(tokenHash, name, context.now) }],
      { label: "Sign-in", undo: false, once: [once] },
      context,
    )
    return { answer: { ok: true }, session: { token } }
  }
