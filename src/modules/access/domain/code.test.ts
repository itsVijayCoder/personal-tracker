import { describe, expect, it } from "vitest"
import { codeBytes, LIMITS, readCode, writeCode } from "."

const every = Uint8Array.from({ length: 256 }, (_byte, index) => index)

describe("a code", () => {
  it("has 16 characters in fours, out of 32 that cannot be taken for one another", () => {
    const code = writeCode(every.slice(0, codeBytes))
    expect(code).toMatch(/^\w{4} \w{4} \w{4} \w{4}$/)
    const used = new Set<string>()
    for (let start = 0; start < 256; start += codeBytes) {
      for (const one of writeCode(every.slice(start, start + codeBytes)).replaceAll(" ", "")) {
        used.add(one)
      }
    }
    expect(used.size).toBe(32)
    for (const lookAlike of "01IO") expect(used).not.toContain(lookAlike)
    expect(16 * Math.log2(used.size)).toBe(LIMITS.codeBits)
  })

  it("is read again however it was typed", () => {
    const code = writeCode(every.slice(0, codeBytes))
    const plain = code.replaceAll(" ", "")
    for (const typed of [code, plain, plain.toLowerCase(), ` ${code.replaceAll(" ", "-")}\n`]) {
      expect(readCode(typed)).toBe(plain)
    }
  })

  it.each(["", "ABCD", "ABCD EFGH JKLM NPQ", "ABCD EFGH JKLM NPQRS", "ABCD EFGH JKLM NPQ0", "€"])(
    "is not %o",
    (typed) => {
      expect(readCode(typed)).toBeNull()
    },
  )
})
