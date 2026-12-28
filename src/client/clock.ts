/** Milliseconds, for how long ago something was on this device. The server never hears of it. */
export const now = (): number => Date.now()

/** Where this device is. */
export const zoneHere = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone
