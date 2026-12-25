import { describe, expect, it } from "vitest"
import type { Access } from "@/shared/contract"
import { refusal } from "."
import { deviceRow, grantRow } from "../../../../tests/fixtures/access"

const now = 1_000_000_000
const open = { unlockedAt: now, lastTouchAt: now, lastReportAt: now }
const locked = deviceRow("phone", { expiresAt: now + 1 })
const unlocked = { ...locked, ...open }
const fresh = grantRow({ kind: "fresh", deviceId: "phone", expiresAt: now + 1 })

const all: Access[] = ["open", "device", "unlocked", "fresh"]
const answers = (session: Partial<Parameters<typeof refusal>[0]>) =>
  all.map((needed) => refusal({ device: null, grant: null, lockAfter: 1, ...session }, needed, now))

describe("open, device, unlocked, fresh", () => {
  it.each([
    ["nobody", {}, [null, "signed_out", "signed_out", "signed_out"]],
    [
      "a device after its 90 days",
      { device: { ...unlocked, expiresAt: now } },
      [null, "signed_out", "signed_out", "signed_out"],
    ],
    ["a locked device", { device: locked }, [null, null, "locked", "locked"]],
    [
      "a locked device with a fresh check",
      { device: locked, grant: fresh },
      [null, null, "locked", "locked"],
    ],
    ["an unlocked device", { device: unlocked }, [null, null, null, "needs_fresh"]],
    [
      "an unlocked device with a fresh check",
      { device: unlocked, grant: fresh },
      [null, null, null, null],
    ],
    [
      "a fresh check that is over",
      { device: unlocked, grant: { ...fresh, expiresAt: now } },
      [null, null, null, "needs_fresh"],
    ],
    [
      "the fresh check of another device",
      { device: unlocked, grant: { ...fresh, deviceId: "laptop" } },
      [null, null, null, "needs_fresh"],
    ],
    [
      "a grant for something else",
      { device: unlocked, grant: { ...fresh, kind: "export" } },
      [null, null, null, "needs_fresh"],
    ],
  ] as const)("%s", (_who, session, expected) => {
    expect(answers(session)).toEqual(expected)
  })
})
