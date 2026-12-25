import { describe, expect, it } from "vitest"
import { nameInput, nameKey } from "./name"

describe("a name", () => {
  it.each([
    ["Main bank", " main  BANK "],
    ["Ｍain bank", "Main bank"],
    ["Café", "Cafe\u0301"],
    ["Love ❤️", "love ❤"],
    ["Main\u200bbank", "mainbank"],
    ["Main\u00a0bank", "Main bank"],
    ["சேமிப்பு", " சேமிப்பு"],
  ])("%j is the same as %j", (one, other) => {
    expect(nameKey(one)).toBe(nameKey(other))
  })

  it.each([
    ["Food", "Food 🍕"],
    ["Main bank", "Mainbank"],
    ["Card 1", "Card 11"],
    ["👨‍👩‍👧", "👨👩👧"],
  ])("%j is another one than %j", (one, other) => {
    expect(nameKey(one)).not.toBe(nameKey(other))
  })

  it("is stored without the spaces around it, as it was typed otherwise", () => {
    expect(nameInput.parse("  Main   bank 🏦 ")).toBe("Main bank 🏦")
  })

  it.each(["", "   ", "\u200b", "\ufe0f"])("cannot be empty: %j", (typed) => {
    expect(nameInput.safeParse(typed).error?.issues[0]?.message).toBe("Give it a name.")
  })

  it("has 40 letters at most", () => {
    expect(nameInput.safeParse("🏦".repeat(40)).success).toBe(true)
    expect(nameInput.safeParse("a".repeat(41)).error?.issues[0]?.message).toBe(
      "Use 40 letters at most.",
    )
  })
})
