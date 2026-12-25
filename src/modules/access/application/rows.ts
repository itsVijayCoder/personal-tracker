import type { Stored } from "@/shared/commit"
import { newId } from "@/shared/id"
import { type Device, openedAt, type Passkey } from "../domain"

/** What every new row starts with. */
export const newRow = (): Stored => ({ id: newId(), version: 0, updatedAt: 0 })

/** A device that signs in now, and is open from now on. */
export const newDevice = (tokenHash: string, name: string, now: number): Device => ({
  ...newRow(),
  tokenHash,
  name,
  ...openedAt(now),
})

/** Named after the device that it was made on. */
export const newPasskey = (
  added: Pick<Passkey, "credentialId" | "publicKey" | "signCount" | "transports">,
  name: string,
): Passkey => ({ ...newRow(), ...added, name, lastUsedAt: null })
