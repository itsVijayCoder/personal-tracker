import type { UseCase } from "@/shared/use-case"
import { type Done, LIMITS, minutes } from "../domain"
import type { ExpiredStore } from "./ports"

/** Throws away what nobody can use any more: devices, grants, and what they and challenges left. */
export const makeClearExpired =
  ({ expired }: { expired: ExpiredStore }): UseCase<unknown, Done> =>
  async (_input, { now }) => {
    // A challenge is made before it is used, so it is over by then as well.
    await expired.clear({ endedBy: now, usedBy: now - minutes(LIMITS.challengeMinutes) })
    return { ok: true }
  }
