import { expect, it } from "vitest"
import { lastUsed } from "./last-used"

const at = (time: string) => Date.parse(`2026-${time}:00+05:30`)
const now = at("12-25T10:00")

it.each([
  ["Used today", at("12-25T00:01")],
  ["Used yesterday", at("12-24T23:59")],
  ["Used 23 December", at("12-23T23:59")],
  ["Used 31 December 2025", at("01-01T00:00") - 1],
  // A clock that is a little behind the server's.
  ["Used today", at("12-25T10:01")],
  ["Used today", at("12-26T00:01")],
  ["Not used yet", null],
])("%s", (words, time) => {
  expect(lastUsed(time, now, "Asia/Kolkata")).toBe(words)
})
