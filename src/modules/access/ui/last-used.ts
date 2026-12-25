import { addDays, todayIn } from "@/shared/date"

const here = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/** When a device or a passkey was used last, by the day where somebody reads it. */
export function lastUsed(at: number | null, now: number, timeZone = here()): string {
  if (at === null) return "Not used yet"
  const day = todayIn(at, timeZone)
  const today = todayIn(now, timeZone)
  // The server's clock can be a little ahead.
  if (day >= today) return "Used today"
  if (day === addDays(today, -1)) return "Used yesterday"
  const words = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "long",
    ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }),
  })
  return `Used ${words.format(at)}`
}
