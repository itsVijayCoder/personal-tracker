import { LIMITS } from "./limits"

/** 32 characters, so each is worth five bits. 0 and O, 1 and I look alike and are left out. */
const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
const length = LIMITS.codeBits / Math.log2(alphabet.length)
const whole = new RegExp(`^[${alphabet}]{${length}}$`)

/** How many random bytes a code is made from. */
export const codeBytes = length

/** A set-up or recovery code as it is shown, in fours. */
export const writeCode = (random: Uint8Array): string =>
  Array.from(random, (byte) => alphabet[byte % alphabet.length])
    .join("")
    .replace(/.{4}(?=.)/g, "$& ")

/** The characters of a code that somebody typed, or nothing if it cannot be one. */
export function readCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, "")
  return whole.test(code) ? code : null
}
