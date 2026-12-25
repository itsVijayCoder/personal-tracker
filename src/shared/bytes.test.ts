import { expect, it } from "vitest"
import { fromBase64Url, toBase64Url } from "./bytes"

it("writes bytes as base64url and reads them again", () => {
  const all = Uint8Array.from({ length: 256 }, (_byte, index) => index)
  for (const length of [0, 1, 2, 3, 256]) {
    const bytes = all.slice(256 - length)
    const text = toBase64Url(bytes)
    expect(text).toMatch(/^[\w-]*$/)
    expect(fromBase64Url(text)).toEqual(bytes)
  }
  expect(toBase64Url(new Uint8Array([251, 255]))).toBe("-_8")
})
