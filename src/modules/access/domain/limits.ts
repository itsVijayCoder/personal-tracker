/** What sign-in and the lock count with. A time is over when `now - then >= limit`. */
export const LIMITS = {
  sessionDays: 90,
  challengeMinutes: 5,
  freshMinutes: 5,
  recoveryMinutes: 10,
  setUpMinutes: 10,
  exportMinutes: 10,
  idleMinutes: 5,
  reportSeconds: 30,
  pinTries: 5,
  pinLength: 6,
  recoveryCodes: 8,
  codeBits: 80,
} as const

export const minutes = (count: number): number => count * 60_000
export const days = (count: number): number => count * 86_400_000
