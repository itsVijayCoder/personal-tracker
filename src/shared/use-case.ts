import type { DateKey } from "./date"

/**
 * A permission that a request brought, such as a fresh passkey check. It was not used and is not
 * over. A use case that rests on it names it in `once`, and so spends it.
 */
export interface Permission {
  id: string
  kind: "set-up" | "recovery" | "fresh" | "export"
  recoveryCodeId: string | null
}

/** What is known about a request before a use case starts. */
export interface Context {
  now: number
  today: DateKey
  timeZone: string
  /** Of a device that is signed in, also on an open route. Whether it is locked is not said here. */
  deviceId: string | null
  grant: Permission | null
  revision: number
  generation: number
}

export type UseCase<I, O> = (input: I, context: Context) => Promise<O>
