import type { Paise } from "@/shared/money"
import { amountLimits } from "@/modules/money/domain"

type Digit = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"
type Sign = "+" | "-" | "÷" | "×"
export type SumKey = Digit | Sign | "." | "back"

/** What was typed, such as "450+120". Only `pressKey` makes a new one, so it is always a sum. */
export interface KeypadState {
  readonly written: string
}
export const emptyKeypad: KeypadState = { written: "" }

/** An amount as if it had been typed. */
export function keypadOf(amount: Paise): KeypadState {
  const part = amount % 100
  const whole = String((amount - part) / 100)
  return { written: part === 0 ? whole : `${whole}.${String(part).padStart(2, "0")}` }
}

/** Room for this many keys on the screen. */
const longest = 26
/** ₹1,00,00,000 has as many. */
const digitsBeforePoint = 8

const isSign = (key: string): key is Sign => /^[-+÷×]$/.test(key)

/** The number that is being typed. Empty after a sign. */
const lastNumber = (written: string) => written.slice(written.search(/[\d.]*$/))

function withSign(written: string, sign: Sign): string {
  if (written === "") return written
  return written.replace(/[-+÷×.]$/, "") + sign
}

function withPoint(written: string): string {
  const number = lastNumber(written)
  if (number.includes(".")) return written
  return written + (number === "" ? "0." : ".")
}

function withDigit(written: string, digit: Digit): string {
  const number = lastNumber(written)
  if (number === "0") return written.slice(0, -1) + digit
  const point = number.indexOf(".")
  const isFull = point < 0 ? number.length >= digitsBeforePoint : number.length > point + 2
  return isFull ? written : written + digit
}

/** What the sum is after one key. A key that makes no sense there changes nothing. */
export function pressKey(state: KeypadState, key: SumKey): KeypadState {
  const { written } = state
  if (key === "back") return { written: written.slice(0, -1) }
  const next = isSign(key)
    ? withSign(written, key)
    : key === "."
      ? withPoint(written)
      : withDigit(written, key)
  return next.length > longest ? state : { written: next }
}

/** Paise as a fraction, so that 100 ÷ 3 × 3 is 100 again and only the result is rounded. */
interface Fraction {
  top: bigint
  bottom: bigint
}

function paiseOf(text: string): bigint {
  const point = text.includes(".") ? text.indexOf(".") : text.length
  const decimals = text.slice(point + 1).padEnd(2, "0")
  return BigInt(text.slice(0, point) + decimals)
}

/** One product, such as "50×2÷3". Null when it divides by zero. */
function product(text: string): Fraction | null {
  let [top, bottom] = [100n, 1n]
  for (const step of `×${text}`.split(/(?=[÷×])/)) {
    const by = paiseOf(step.slice(1))
    // Both sides are in paise, a hundred to the rupee.
    if (step.startsWith("×")) [top, bottom] = [top * by, bottom * 100n]
    else [top, bottom] = [top * 100n, bottom * by]
  }
  return bottom === 0n ? null : { top, bottom }
}

/** To whole paise, half a paisa up. Only for what is not below zero. */
const rounded = ({ top, bottom }: Fraction): bigint => (top * 2n + bottom) / (bottom * 2n)

/** The result of a sum. An amount that has a problem cannot be saved. */
export type SumResult =
  | { amount: Paise; problem: null | "too-little" | "too-much" }
  | { amount: null; problem: "nothing-typed" | "divided-by-zero" | "below-zero" | "too-much" }

/** What the sum comes to. × and ÷ come first, and a sign at the end does not count yet. */
export function amountOf({ written }: KeypadState): SumResult {
  if (written === "") return { amount: null, problem: "nothing-typed" }
  let sum: Fraction = { top: 0n, bottom: 1n }
  for (const part of written.replace(/[-+÷×]$/, "").split(/(?=[-+])/)) {
    const next = product(part.replace(/^[-+]/, ""))
    if (next === null) return { amount: null, problem: "divided-by-zero" }
    const top = part.startsWith("-") ? -next.top : next.top
    sum = { top: sum.top * next.bottom + top * sum.bottom, bottom: sum.bottom * next.bottom }
  }
  if (sum.top < 0n) return { amount: null, problem: "below-zero" }

  const whole = rounded(sum)
  if (whole > BigInt(Number.MAX_SAFE_INTEGER)) return { amount: null, problem: "too-much" }
  const amount = Number(whole)
  if (amount > amountLimits.most) return { amount, problem: "too-much" }
  return { amount, problem: amount < amountLimits.least ? "too-little" : null }
}
