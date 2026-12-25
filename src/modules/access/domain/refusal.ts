import type { Access } from "@/shared/contract"
import { isLocked, type LockAfter } from "./lock"
import type { Device, Grant } from "./stored"

/** What a request brings with it, as the database knows it. */
export interface Session {
  device: Device | null
  /** One that was not used yet. */
  grant: Grant | null
  lockAfter: LockAfter
}

/** The device and the grant, as far as they still count. A grant works on its own device only. */
export function current({ device, grant }: Pick<Session, "device" | "grant">, now: number) {
  const signedIn = device !== null && now < device.expiresAt ? device : null
  const works =
    grant !== null &&
    now < grant.expiresAt &&
    (grant.deviceId === null || grant.deviceId === signedIn?.id)
  return { device: signedIn, grant: works ? grant : null }
}

/** Why a request may not go on, or nothing. The one place that says what each access needs. */
export function refusal(
  session: Session,
  needed: Access,
  now: number,
): "signed_out" | "locked" | "needs_fresh" | null {
  if (needed === "open") return null
  const { device, grant } = current(session, now)
  if (device === null) return "signed_out"
  if (needed === "device") return null
  if (isLocked(device, session.lockAfter, now)) return "locked"
  if (needed === "unlocked") return null
  return grant?.kind === "fresh" ? null : "needs_fresh"
}
