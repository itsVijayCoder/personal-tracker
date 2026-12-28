import { expect, it } from "vitest"
import type { MoneyStep } from "../domain"
import { type Access, placeFor } from "./place"

const signedOut = (setUpOpen: boolean): Access => ({ is: "signed_out", setUpOpen })
const locked = (pinTriesLeft: number | null): Access => ({
  is: "locked",
  pinTriesLeft,
  fingerprintFirst: true,
})
const unlocked = (missing: "pin" | "codes" | MoneyStep | null): Access => ({
  is: "unlocked",
  missing,
})

it.each<[string, Access, string, string | null]>([
  ["nobody knows yet", { is: "asking" }, "/money", null],
  ["the app cannot be reached", { is: "unreachable", why: "" }, "/money", null],
  ["the lock covers any page", locked(5), "/money", null],
  ["the lock covers set-up too", locked(null), "/set-up", null],
  ["there is no owner yet", signedOut(true), "/money", "/set-up"],
  ["there is no owner yet", signedOut(true), "/sign-in", "/set-up"],
  ["a stranger", signedOut(false), "/money", "/sign-in"],
  ["a stranger who tries set-up", signedOut(false), "/set-up", "/sign-in"],
  ["set-up without an MPIN", unlocked("pin"), "/", "/set-up"],
  ["set-up without saved codes", unlocked("codes"), "/money", "/set-up"],
  ["set-up without a bank account", unlocked("accounts"), "/", "/set-up"],
  ["set-up that was left at its last step", unlocked("bills"), "/money", "/set-up"],
  ["set-up that goes on", unlocked("income"), "/set-up", "/set-up"],
  ["an open app", unlocked(null), "/money", "/money"],
  ["an open app at the door", unlocked(null), "/sign-in", "/"],
  ["an open app after set-up", unlocked(null), "/set-up", "/"],
])("%s: %o at %s belongs at %s", (_about, access, path, place) => {
  expect(placeFor(access, path)).toBe(place)
})
