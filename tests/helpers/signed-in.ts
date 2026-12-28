import { createHash, createHmac } from "node:crypto"
import type { BrowserContext } from "@playwright/test"
import type { MoneyStep } from "../../src/modules/access/domain"
import { fixedNow } from "./clock"
import { changeSettings, insertRows } from "./database"
import { madeUpSecrets } from "./secrets.mjs"

const token = "T".repeat(43)
const now = Date.parse(fixedNow)
const everyRow = { version: 1, updated_at: now }

/** The MPIN of Ravi, who owns the app in these tests. */
export const pin = "485173"

/** How far somebody is on the way into the app. */
export type Stage =
  "nobody" | "without MPIN" | "without codes" | `at ${MoneyStep}` | "signed out" | "locked" | "open"

/** Makes Ravi the owner, and the browser of a test the device that `stage` says. */
export async function goTo(stage: Stage, context: BrowserContext, state: string): Promise<void> {
  if (stage === "nobody") return
  const salt = "a made-up salt"
  const hash = createHmac("sha256", Buffer.from(madeUpSecrets.HMAC_KEY, "hex"))
    .update(`pin\0${salt} ${pin}`)
    .digest("base64url")
  const step = /^at (.+)/.exec(stage)?.[1]
  // Whoever is asked for anything before that has not come to money, or has long been there.
  const isDone = step === undefined && stage !== "without MPIN" && stage !== "without codes"
  if (step !== undefined) await changeSettings(state, { set_up_next: step })
  if (isDone) await changeSettings(state, { tracking_since: "2026-12-01" })
  await insertRows(state, {
    owner: {
      ...everyRow,
      id: "owner",
      ...(stage !== "without MPIN" && stage !== "without codes" && { codes_saved_at: now }),
    },
    ...(stage !== "without MPIN" && { pins: { ...everyRow, id: "pins", hash, salt } }),
    passkeys: {
      ...everyRow,
      id: "passkey",
      credential_id: "cmF2aQ",
      public_key: "cmF2aQ",
      sign_count: 0,
      transports: "[]",
      name: "Ravi's phone",
    },
    devices: {
      ...everyRow,
      id: "device",
      token_hash: createHash("sha256").update(token).digest("base64url"),
      name: "Ravi's phone",
      expires_at: now + 90 * 86_400_000,
      ...(stage !== "locked" && { unlocked_at: now }),
      last_touch_at: now,
      last_report_at: now,
    },
  })
  if (stage === "signed out") return
  await context.addCookies([
    {
      name: "__Host-session",
      value: token,
      domain: "localhost",
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Lax",
    },
  ])
}
