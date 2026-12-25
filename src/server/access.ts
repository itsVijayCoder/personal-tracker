import { current, refusal, type Session } from "@/modules/access/domain"
import type { State } from "@/platform/database/state"
import type { Access } from "@/shared/contract"
import { todayIn } from "@/shared/date"
import { AppError } from "@/shared/errors"
import type { Context } from "@/shared/use-case"
import { tokenIn } from "./cookies"

/**
 * Lets a request in, or throws. It reads the revision before anything else is read, together with
 * whatever the permission rests on, so that `commit` notices when either has changed since.
 */
export type AccessCheck = (request: Request, needed: Access, now: number) => Promise<Context>

interface Ports {
  hash: (token: string) => Promise<string>
  /** All of it from one moment. */
  read: (hashes: {
    session: string | null
    grant: string | null
  }) => Promise<{ state: State; session: Session }>
}

const messages = {
  signed_out: "Sign in first.",
  locked: "The app is locked.",
  needs_fresh: "Confirm with your fingerprint first.",
}

export const makeAccessCheck =
  ({ hash, read }: Ports): AccessCheck =>
  async (request, needed, now) => {
    const hashOf = async (name: "session" | "grant") => {
      const token = tokenIn(request, name)
      return token === null ? null : hash(token)
    }
    const { state, session } = await read({
      session: await hashOf("session"),
      grant: await hashOf("grant"),
    })
    const refused = refusal(session, needed, now)
    if (refused !== null) throw new AppError(refused, messages[refused])

    const { device, grant } = current(session, now)
    return {
      ...state,
      now,
      today: todayIn(now, state.timeZone),
      deviceId: device?.id ?? null,
      grant: grant && { id: grant.id, kind: grant.kind, recoveryCodeId: grant.recoveryCodeId },
    }
  }
