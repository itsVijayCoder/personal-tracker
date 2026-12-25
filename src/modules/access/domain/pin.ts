import * as z from "zod"
import { LIMITS } from "./limits"

const digits = new RegExp(`^[0-9]{${LIMITS.pinLength}}$`)

/** Why an MPIN cannot be chosen, or nothing. A run follows the keys, so 0 comes after 9. */
export function pinProblem(pin: string): "length" | "repeat" | "run" | null {
  if (!digits.test(pin)) return "length"
  const steps = Array.from(
    pin.slice(1),
    (digit, index) => (Number(digit) - Number(pin[index]) + 10) % 10,
  )
  const allAre = (step: number) => steps.every((one) => one === step)
  if (allAre(0)) return "repeat"
  return allAre(1) || allAre(9) ? "run" : null
}

/** What can be sent as an MPIN. Whether it may be chosen is for `pinProblem` to say. */
export const pinInput = z.string().regex(digits, `An MPIN has ${LIMITS.pinLength} digits`)
