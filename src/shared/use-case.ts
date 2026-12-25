import type { DateKey } from "./date"

/** What is known about a request before a use case starts. */
export interface Context {
  now: number
  today: DateKey
  timeZone: string
  deviceId: string | null
  revision: number
  generation: number
}

export type UseCase<I, O> = (input: I, context: Context) => Promise<O>
