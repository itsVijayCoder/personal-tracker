import type { State } from "@/platform/database/state"
import type { Access } from "@/shared/contract"
import { todayIn } from "@/shared/date"
import { AppError } from "@/shared/errors"
import type { Context } from "@/shared/use-case"

/**
 * Lets a request in, or throws. It reads the revision before anything else is read, together with
 * whatever the permission rests on, so that `commit` notices when either has changed since.
 */
export type AccessCheck = (request: Request, needed: Access, now: number) => Promise<Context>

/** There are no sessions yet, so whatever needs one is refused. */
export const makeAccessCheck =
  (read: () => Promise<State>): AccessCheck =>
  async (_request, needed, now) => {
    if (needed !== "open") throw new AppError("signed_out", "Sign in first.")
    const state = await read()
    return { ...state, now, today: todayIn(now, state.timeZone), deviceId: null }
  }
