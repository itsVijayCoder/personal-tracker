import type { AddAnswer, AddOptions, Passkey } from "../domain"

/** The rows that the use cases of access start from. */
export interface AccessReader {
  hasOwner: () => Promise<boolean>
}

/**
 * What must count at once or may not be repeated. Each is one conditional update outside `commit`:
 * it never answers `busy`, does not raise the revision, and a use case that makes one does not also
 * commit.
 */
export interface AccessStore {
  /** Counts an MPIN try before anybody compares it. After five it allows none. */
  countTry: (deviceId: string) => Promise<{ allowed: boolean; left: number }>
  /** Only while the stored MPIN still has this hash. Says whether the device is open now. */
  unlockWithPin: (deviceId: string, pinHash: string, now: number) => Promise<boolean>
  lock: (deviceId: string) => Promise<void>
  /** Only while the device is still in the same unlocked stretch, so a late report opens nothing. */
  reportTouch: (
    deviceId: string,
    at: { touch: number; report: number },
    stillUnlockedSince: number,
  ) => Promise<boolean>
}

/** Every answer it refuses is refused with the same words, which say nothing about the reason. */
export interface PasskeyChecker {
  startAdd: (challenge: string, known: readonly Passkey[]) => AddOptions
  /** The answer must be to this challenge, from the app's own page, and with a checked person. */
  finishAdd: (
    answer: AddAnswer,
    challenge: string,
  ) => Promise<Pick<Passkey, "credentialId" | "publicKey" | "signCount" | "transports">>
}

export interface Secrets {
  /** Signed with a key that is not in the database. */
  hmac: (purpose: "pin" | "challenge", data: Uint8Array) => Promise<Uint8Array>
  /** SHA-256 as base64url. Only for what nobody could guess: tokens, codes and challenges. */
  hash: (text: string) => Promise<string>
  random: (bytes: number) => Uint8Array
  /** Compares two hashes, always in the same time. */
  same: (one: string, other: string) => boolean
}
