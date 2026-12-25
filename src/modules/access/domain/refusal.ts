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

export const isOver = ({ expiresAt }: { expiresAt: number }, now: number): boolean =>
  now >= expiresAt

/** Why a request may not go on, or nothing. The one place that says what each access needs. */
export function refusal(
  { device, grant, lockAfter }: Session,
  needed: Access,
  now: number,
): "signed_out" | "locked" | "needs_fresh" | null {
  if (needed === "open") return null
  if (device === null || isOver(device, now)) return "signed_out"
  if (needed === "device") return null
  if (isLocked(device, lockAfter, now)) return "locked"
  if (needed === "unlocked") return null
  const isFresh = grant?.kind === "fresh" && grant.deviceId === device.id && !isOver(grant, now)
  return isFresh ? null : "needs_fresh"
}
