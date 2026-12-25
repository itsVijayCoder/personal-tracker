import type { Committer } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import { type Device, type Done, openedAt, type Passkey, type UseAnswer } from "../domain"
import { checkPasskey, type PasskeyPorts } from "./check-passkey"
import { deviceOf } from "./device-of"
import type { AccessReader } from "./ports"
import { makeToken, type WithTokens } from "./tokens"

/** Opens this device with a passkey, gives it a new token and all its MPIN tries back. */
export const makeFinishUnlock =
  (
    ports: PasskeyPorts & {
      access: Pick<AccessReader, "device">
      commit: Committer<{ passkeys: Passkey; devices: Device }>
    },
  ): UseCase<{ answer: UseAnswer }, WithTokens<Done>> =>
  async ({ answer }, context) => {
    const { once, change } = await checkPasskey(ports, answer, "unlock", context)
    const before = await ports.access.device(deviceOf(context))
    if (before === null) throw new AppError("signed_out", "This device was signed out.")

    const { token, tokenHash } = await makeToken(ports.secrets)
    const after = { ...before, tokenHash, ...openedAt(context.now) }
    await ports.commit.commit(
      [change, { op: "update", table: "devices", before, after }],
      { label: "Unlock", undo: false, once: [once] },
      context,
    )
    return { answer: { ok: true }, session: { token } }
  }
