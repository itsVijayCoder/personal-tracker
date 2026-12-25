import type { Stored } from "@/shared/commit"
import type { Permission } from "@/shared/use-case"
import type { Transport } from "./passkey"

/** The one row that says the app belongs to somebody. */
export interface Owner extends Stored {
  /** Nothing while nobody has said that the newest recovery codes are saved. */
  codesSavedAt: number | null
}

export interface Passkey extends Stored {
  /** What the browser calls it, as base64url. */
  credentialId: string
  /** The COSE key, as base64url. */
  publicKey: string
  signCount: number
  transports: readonly Transport[]
  name: string
  lastUsedAt: number | null
}

/** A session. Its token is in the cookie of the device and nowhere else. */
export interface Device extends Stored {
  tokenHash: string
  name: string
  expiresAt: number
  unlockedAt: number | null
  lastTouchAt: number
  lastReportAt: number
  wrongPins: number
}

/** A permission for one thing, such as creating the first passkey. Used once, and not for long. */
export interface Grant extends Stored, Permission {
  tokenHash: string
  /** Whose it is. Set-up and recovery happen before there is a device. */
  deviceId: string | null
  expiresAt: number
}

/** The one MPIN. `updatedAt` is when it was chosen. */
export interface Pin extends Stored {
  hash: string
  salt: string
}

export interface RecoveryCode extends Stored {
  hash: string
}
