import { todayIn } from "../../src/shared/date"
import type { Context } from "../../src/shared/use-case"
import { fixedNow, timeZone } from "./clock"

const now = Date.parse(fixedNow)

/** An ordinary request at the fixed time, with what a test wants to be different. */
export const contextOf = (different: Partial<Context> = {}): Context => ({
  now,
  today: todayIn(now, timeZone),
  timeZone,
  deviceId: "phone",
  grant: null,
  revision: 0,
  generation: 0,
  ...different,
})
