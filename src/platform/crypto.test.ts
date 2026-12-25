import { describe, expect, it } from "vitest"
import { fromBase64Url, toBase64Url } from "@/shared/bytes"
import { makeSecrets } from "./crypto"

const key = "0b".repeat(32)
const text = (value: string) => new TextEncoder().encode(value)
const secrets = makeSecrets(key)

describe("hmac", () => {
  it("is HMAC-SHA-256 of the purpose, a zero and the data", async () => {
    const own = await crypto.subtle.importKey(
      "raw",
      new Uint8Array(32).fill(0x0b),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    )
    const expected = await crypto.subtle.sign("HMAC", own, text("pin\0data"))
    expect(await secrets.hmac("pin", text("data"))).toEqual(new Uint8Array(expected))
  })

  it("differs with the purpose and the key", async () => {
    const all = await Promise.all([
      secrets.hmac("pin", text("data")),
      secrets.hmac("challenge", text("data")),
      makeSecrets("0c".repeat(32)).hmac("pin", text("data")),
    ])
    expect(new Set(all.map(toBase64Url)).size).toBe(3)
  })

  it.each(["", "short", "0b".repeat(31), "zz".repeat(32)])(
    "refuses to work with %o as the key, and does not repeat it",
    async (wrong) => {
      const failure: unknown = await makeSecrets(wrong)
        .hmac("pin", text("data"))
        .catch((error: unknown) => error)
      expect(failure).toBeInstanceOf(Error)
      expect(String(failure)).toBe("Error: Impossible: HMAC_KEY is not 64 hexadecimal digits")
    },
  )
})

it("hashes text with SHA-256", async () => {
  // The first example of FIPS 180-2.
  const expected = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
  const hash = fromBase64Url(await secrets.hash("abc"))
  expect(Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("")).toBe(expected)
})

it("compares texts of any length", () => {
  expect(secrets.same("one", "one")).toBe(true)
  for (const other of ["two", "on", "ones", ""]) expect(secrets.same("one", other)).toBe(false)
})

it("gives as many random bytes as asked for, never the same", () => {
  expect(secrets.random(32)).toHaveLength(32)
  expect(secrets.random(32)).not.toEqual(secrets.random(32))
})
