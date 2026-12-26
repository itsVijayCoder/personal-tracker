import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { type AmountStyle, formatAmount, paise, readAmount, rupees } from "./money"

const indian: AmountStyle = { sign: "₹", grouping: "indian" }
const western: AmountStyle = { sign: "₹", grouping: "western" }

describe("paise", () => {
  it("takes whole numbers only", () => {
    expect(paise.parse(-150)).toBe(-150)
    for (const value of [1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, "150"]) {
      expect(paise.safeParse(value).success).toBe(false)
    }
  })
})

describe("rupees", () => {
  it.each([
    [1.5, 150],
    [0.1 + 0.2, 30],
    [570.55, 57_055],
    [-1.5, -150],
  ])("%d rupees are %i paise", (amount, expected) => {
    expect(rupees(amount)).toBe(expected)
  })

  it("refuses what is not an amount", () => {
    expect(() => rupees(Number.NaN)).toThrow()
    expect(() => rupees(Number.POSITIVE_INFINITY)).toThrow()
  })
})

describe("formatAmount", () => {
  it.each<[number, AmountStyle, string]>([
    [100_000, indian, "₹1,00,000"],
    [100_000, western, "₹100,000"],
    [12_345_678, indian, "₹1,23,45,678"],
    [570.5, indian, "₹570.50"],
    [570.05, indian, "₹570.05"],
    [570, indian, "₹570"],
    [0, indian, "₹0"],
    [-570, indian, "−₹570"],
    [-0.5, indian, "−₹0.50"],
    [1000, { sign: "Rs", grouping: "indian" }, "Rs1,000"],
    [-1000, { sign: "", grouping: "western" }, "−1,000"],
  ])("%d rupees", (amount, style, expected) => {
    expect(formatAmount(rupees(amount), style)).toBe(expected)
  })

  it("never loses a digit", async () => {
    const anyStyle = fc.record<AmountStyle>({
      sign: fc.constantFrom("₹", "Rs", "$", "€", ""),
      grouping: fc.constantFrom("indian", "western"),
    })
    await fc.assert(
      fc.property(fc.maxSafeInteger(), anyStyle, (amount, style) => {
        const [whole = "", part = "00"] = formatAmount(amount, style)
          .replace("−", "-")
          .replaceAll(/[^\d.-]/g, "")
          .split(".")
        expect(BigInt(whole + part)).toBe(BigInt(amount))
      }),
    )
  })

  it("refuses a part of a paisa", () => {
    expect(() => formatAmount(1.5, indian)).toThrow()
  })
})

describe("readAmount", () => {
  it.each([
    ["1500", 150_000],
    ["1,500", 150_000],
    ["1,00,000", 10_000_000],
    ["100,000", 10_000_000],
    [" ₹ 570.5 ", 57_050],
    ["Rs570.05", 57_005],
    [".5", 50],
    ["7.", 700],
    ["0", 0],
  ])("reads %s", (text, expected) => {
    expect(readAmount(text)).toBe(expected)
  })

  // Some write a comma before the paise. Read as 15, that would be wrong without anybody noticing.
  it.each([
    "",
    "abc",
    "1,5",
    "1,50",
    "1.234,50",
    "1.234",
    "-5",
    "1 500",
    "1..5",
    ".",
    "9".repeat(14),
  ])("does not guess what %j means", (text) => {
    expect(readAmount(text)).toBeNull()
  })

  it("reads back whatever is written", async () => {
    await fc.assert(
      fc.property(fc.nat(1_000_000_000_00), fc.constantFrom(indian, western), (amount, style) => {
        expect(readAmount(formatAmount(amount, style))).toBe(amount)
      }),
    )
  })
})
