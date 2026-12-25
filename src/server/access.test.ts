import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Access } from "@/shared/contract"
import { AppError } from "@/shared/errors"
import { deviceRow, grantRow } from "../../tests/fixtures/access"
import { inD1 } from "../../tests/worker/access-worlds"
import { origin } from "../../tests/worker/requests"
import { makeContainer } from "./container"

const now = 1_000_000_000
const { checkAccess } = makeContainer(env)

/** Tokens as we make them, and the hash that the database keeps of one. */
const [session, grant, stranger] = ["s", "g", "x"].map((one) => one.repeat(43))
async function hashOf(token = ""): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))
  const text = btoa(String.fromCharCode(...new Uint8Array(hash)))
  return text.replaceAll("+", "-").replaceAll("/", "_").replace("=", "")
}
const unlocked = { unlockedAt: now, lastTouchAt: now, lastReportAt: now }

const ask = (cookie: string, needed: Access) => {
  const headers: Record<string, string> = cookie === "" ? {} : { cookie }
  return checkAccess(new Request(`${origin}/api/x`, { headers }), needed, now)
}
const outcome = (cookie: string, needed: Access) =>
  ask(cookie, needed).then(
    () => "in",
    (error: unknown) => (error instanceof AppError ? error.code : error),
  )
const mine = `__Host-session=${session ?? ""}`
const withGrant = `${mine}; __Host-grant=${grant ?? ""}`

beforeEach(async () => {
  await inD1({
    devices: [deviceRow("phone", { ...unlocked, tokenHash: await hashOf(session) })],
    grants: [grantRow({ kind: "fresh", deviceId: "phone", tokenHash: await hashOf(grant) })],
  })
})

describe("the session of a request", () => {
  it("comes from its cookie, wherever that stands among others", async () => {
    for (const cookie of [mine, `a=1; ${mine}`, `${mine};b=2`, `x__Host-session=no; ${mine}`]) {
      expect(await ask(cookie, "unlocked")).toMatchObject({ deviceId: "phone", grant: null, now })
    }
  })

  it.each([
    ["no cookie", ""],
    ["another token", `__Host-session=${stranger ?? ""}`],
    ["the hash instead of the token", "hash"],
    ["the cookie of a grant", `__Host-session=${grant ?? ""}`],
    ["another name", `session=${session ?? ""}`],
    ["an empty token", "__Host-session="],
    ["a token with something behind it", `${mine}x`],
  ])("is none with %s", async (_, given) => {
    const cookie = given === "hash" ? `__Host-session=${await hashOf(session)}` : given
    expect(await outcome(cookie, "device")).toBe("signed_out")
    expect(await ask(cookie, "open")).toMatchObject({ deviceId: null, grant: null })
  })

  it("is read in one batch with the revision, and nothing else is asked", async () => {
    const batch = vi.spyOn(env.DB, "batch")
    await ask(withGrant, "fresh")
    expect(batch).toHaveBeenCalledOnce()
    batch.mockRestore()
  })

  it("locks after what is chosen in Settings", async () => {
    const twoMinutesAgo = now - 2 * 60_000
    await env.DB.prepare("UPDATE settings SET lock_after = 5").run()
    await env.DB.prepare("UPDATE devices SET last_report_at = ?").bind(twoMinutesAgo).run()
    expect(await outcome(mine, "unlocked")).toBe("in")
    await env.DB.prepare("UPDATE settings SET lock_after = 1").run()
    expect(await outcome(mine, "unlocked")).toBe("locked")
  })
})

describe("a fresh check", () => {
  it("is needed, and given to the use case so that it can spend it", async () => {
    expect(await outcome(mine, "fresh")).toBe("needs_fresh")
    expect(await ask(withGrant, "fresh")).toMatchObject({
      grant: { id: "grant", kind: "fresh", recoveryCodeId: null },
    })
  })

  it("does not count once it was used", async () => {
    await env.DB.prepare("INSERT INTO used_once VALUES ('challenge', 'grant', 1)").run()
    expect(await outcome(withGrant, "fresh")).toBe("in")
    await env.DB.prepare("INSERT INTO used_once VALUES ('grant', 'grant', 1)").run()
    expect(await outcome(withGrant, "fresh")).toBe("needs_fresh")
    expect(await ask(withGrant, "unlocked")).toMatchObject({ grant: null })
  })
})
