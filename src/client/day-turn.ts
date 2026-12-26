import type { QueryClient } from "@tanstack/react-query"
import { minutesInto } from "@/shared/date"
import { isWaiting } from "./changes"
import { now } from "./clock"

const second = 1000
const minute = 60 * second

/** How long it is until another day begins in a time zone, by the clock of this device. */
const untilMidnight = (time: number, timeZone: string): number =>
  (24 * 60 - minutesInto(time, timeZone)) * minute - (time % minute)

/**
 * Reads what is on the screen again when another day begins, as "today" is in most of it and only
 * the server says which day it is. The clock of a device can be a little fast, so it asks twice.
 */
export function followDays(
  client: QueryClient,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): () => void {
  let next: ReturnType<typeof setTimeout>
  const read = () => {
    // After a change everything is read again in any case, and before it an answer could miss it.
    if (!isWaiting(client)) void client.invalidateQueries()
  }
  const wait = () => {
    next = setTimeout(
      () => {
        read()
        next = setTimeout(() => {
          read()
          wait()
        }, minute)
      },
      untilMidnight(now(), timeZone) + second,
    )
  }
  wait()
  return () => {
    clearTimeout(next)
  }
}
