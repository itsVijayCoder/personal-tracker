import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { amountOf, emptyKeypad, type KeypadState, pressKey, type SumKey } from "./keypad"

const faces: Record<string, SumKey> = { "/": "÷", "*": "×", "<": "back" }

/** Presses one key for each character. `<` deletes. */
const typed = (keys: string): KeypadState =>
  Array.from(keys).reduce(
    (state, key) => pressKey(state, faces[key] ?? (key as SumKey)),
    emptyKeypad,
  )

const written = (keys: string) => typed(keys).written
const sum = (keys: string) => amountOf(typed(keys))

describe("amountOf", () => {
  it.each([
    ["450+120", 570_00],
    ["100/3", 33_33],
    ["200/3", 66_67],
    ["100+50*2", 200_00],
    ["100-60/3", 80_00],
    ["100/3*3", 100_00],
    ["2*3*4", 24_00],
    ["5-10+20", 15_00],
    ["1234567.89", 12_34_567_89],
    // Half a paisa goes up.
    ["2.01/2", 1_01],
  ])("%s is %i paise", (keys, amount) => {
    expect(sum(keys)).toEqual({ amount, problem: null })
  })

  it("adds up ₹0.10 and ₹0.20 to ₹0.30 exactly, which is too little to save", () => {
    expect(sum("0.1+0.2")).toEqual({ amount: 30, problem: "too-little" })
  })

  it.each(["450+", "450-", "450*", "450/", "450."])(
    "takes %s for 450 while it is typed",
    (keys) => {
      expect(sum(keys)).toEqual({ amount: 450_00, problem: null })
    },
  )

  it("has no amount before anything is typed", () => {
    expect(sum("")).toEqual({ amount: null, problem: "nothing-typed" })
  })

  it.each(["100/0", "100/0.", "100/0.00", "5+100/0*3", "0/0"])("cannot save %s", (keys) => {
    expect(sum(keys)).toEqual({ amount: null, problem: "divided-by-zero" })
  })

  it.each(["100-200", "0-0.01"])("cannot save a sum below zero, %s", (keys) => {
    expect(sum(keys)).toEqual({ amount: null, problem: "below-zero" })
  })

  it("saves from ₹1 to ₹1,00,00,000 and says what is wrong beyond", () => {
    expect(sum("0")).toEqual({ amount: 0, problem: "too-little" })
    expect(sum("0.99")).toEqual({ amount: 99, problem: "too-little" })
    expect(sum("1")).toEqual({ amount: 1_00, problem: null })
    expect(sum("10000000")).toEqual({ amount: 1_00_00_000_00, problem: null })
    expect(sum("10000000.01")).toEqual({ amount: 1_00_00_000_01, problem: "too-much" })
    expect(sum("99999999*99999999")).toEqual({ amount: null, problem: "too-much" })
  })

  it("shares an amount so that the parts miss the whole by less than a paisa each", async () => {
    const parts = fc.integer({ min: 1, max: 99 })
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 1_00_00_000 }), parts, (whole, by) => {
        const { amount } = sum(`${whole}/${by}`)
        expect(Math.abs((amount ?? Number.NaN) * by - whole * 100) * 2).toBeLessThanOrEqual(by)
      }),
    )
  })
})

describe("pressKey", () => {
  it("keeps the last of two signs in a row", () => {
    expect(written("100+-*20")).toBe("100×20")
    expect(sum("100+*2")).toEqual({ amount: 200_00, problem: null })
  })

  it("does not begin with a sign", () => {
    expect(written("+-*/")).toBe("")
  })

  it("lets a sign take the place of a point with nothing behind it", () => {
    expect(written("5.+")).toBe("5+")
  })

  it("does not take a third decimal, also not in a later number", () => {
    expect(written("1.234")).toBe("1.23")
    expect(written("5+1.234")).toBe("5+1.23")
  })

  it("begins a number that starts with a point with a zero", () => {
    expect(written(".5+.5")).toBe("0.5+0.5")
  })

  it("takes one point in each number", () => {
    expect(written("1..5.2+1.5")).toBe("1.52+1.5")
  })

  it("has no zeros in front", () => {
    expect(written("007")).toBe("7")
    expect(written("5+007")).toBe("5+7")
    expect(written("00.05")).toBe("0.05")
  })

  it("does not take a ninth digit before the point", () => {
    expect(written("1234567890.12")).toBe("12345678.12")
  })

  it("deletes the last key, and nothing when there is none", () => {
    expect(written("12+<")).toBe("12")
    expect(written("1<<")).toBe("")
  })

  it("stops when the sum is as long as the screen can show", () => {
    expect(written("1+".repeat(30))).toHaveLength(26)
  })
})
