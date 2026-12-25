import { invariant } from "@/shared/invariant"

export interface Clock {
  now(): number
}

const systemClock: Clock = { now: () => Date.now() }

/** `FIXED_NOW` stops the clock for the browser tests, and only there. */
export function clockFor(env: { ENVIRONMENT: string; FIXED_NOW?: string }): Clock {
  if (env.ENVIRONMENT !== "test" || env.FIXED_NOW === undefined) return systemClock
  const now = Date.parse(env.FIXED_NOW)
  invariant(!Number.isNaN(now), "FIXED_NOW is not a moment")
  return { now: () => now }
}
