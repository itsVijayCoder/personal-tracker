import type { Stored } from "@/shared/commit"
import { newId } from "@/shared/id"
import { type Device, type Grant, LIMITS, minutes, openedAt, type Passkey } from "../domain"
import type { Secrets } from "./ports"
import { makeToken } from "./tokens"

/** What every new row starts with. */
export const newRow = (): Stored => ({ id: newId(), version: 0, updatedAt: 0 })

/** A device that signs in now, and is open from now on. */
export const newDevice = (tokenHash: string, name: string, now: number): Device => ({
  ...newRow(),
  tokenHash,
  name,
  ...openedAt(now),
})

const lasts = {
  "set-up": LIMITS.setUpMinutes,
  recovery: LIMITS.recoveryMinutes,
  fresh: LIMITS.freshMinutes,
  export: LIMITS.exportMinutes,
}

/** A permission for one thing, and the cookie that brings it back. */
export async function newGrant(
  secrets: Pick<Secrets, "hash" | "random">,
  kind: keyof typeof lasts,
  now: number,
  of: Partial<Pick<Grant, "deviceId" | "recoveryCodeId">> = {},
) {
  const { token, tokenHash } = await makeToken(secrets)
  const row: Grant = {
    ...newRow(),
    tokenHash,
    kind,
    deviceId: null,
    recoveryCodeId: null,
    expiresAt: now + minutes(lasts[kind]),
    ...of,
  }
  return {
    change: { op: "insert", table: "grants", row } as const,
    grant: { token, minutes: lasts[kind] },
  }
}

/** Named after the device that it was made on. */
export const newPasskey = (
  added: Pick<Passkey, "credentialId" | "publicKey" | "signCount" | "transports">,
  name: string,
): Passkey => ({ ...newRow(), ...added, name, lastUsedAt: null })
