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
