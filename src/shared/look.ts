import type { AmountStyle } from "./money"

/** What can be chosen about the look. Each is an attribute on <html> that tokens.css answers to. */
export const looks = {
  theme: ["auto", "day", "night"],
  sky: ["blue", "sea", "dawn", "slate"],
  buttons: ["ink", "blue", "green", "violet"],
  motion: ["full", "calm"],
} as const

/** How things are shown: the same on the device, before anybody has unlocked it, and in Settings. */
export type Look = { [Name in keyof typeof looks]: (typeof looks)[Name][number] } & AmountStyle & {
    /** Dots in place of every figure. */
    hidden: boolean
  }

export const initialLook: Look = {
  theme: "auto",
  sky: "blue",
  buttons: "ink",
  motion: "full",
  sign: "₹",
  grouping: "indian",
  hidden: false,
}
