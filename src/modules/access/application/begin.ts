import type { Passkey, RecoveryCode } from "../domain"
import type { Secrets } from "./ports"
import { replaceCodes } from "./recovery-codes"
import { newDevice, newGrant, newPasskey } from "./rows"
import { makeToken } from "./tokens"

/**
 * What set-up and recovery both end with: one passkey, this device open, and eight new codes. Making
 * the passkey was a check of the person, so it also gives the fresh check for choosing an MPIN.
 */
export async function begin(
  secrets: Pick<Secrets, "hash" | "random">,
  {
    added,
    name,
    now,
    oldCodes,
  }: {
    added: Pick<Passkey, "credentialId" | "publicKey" | "signCount" | "transports">
    name: string
    now: number
    oldCodes: readonly RecoveryCode[]
  },
) {
  const { token, tokenHash } = await makeToken(secrets)
  const device = newDevice(tokenHash, name, now)
  const fresh = await newGrant(secrets, "fresh", now, { deviceId: device.id })
  const { codes, changes } = await replaceCodes(secrets, oldCodes)
  return {
    codes,
    changes: [
      { op: "insert", table: "passkeys", row: newPasskey(added, name) } as const,
      { op: "insert", table: "devices", row: device } as const,
      fresh.change,
      ...changes,
    ],
    tokens: { session: { token }, grant: fresh.grant },
  }
}
