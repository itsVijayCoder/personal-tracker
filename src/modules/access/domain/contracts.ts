import * as z from "zod"
import { contract } from "@/shared/contract"
import { timeZone } from "@/shared/date"
import { addAnswerInput, type AddOptions, useAnswerInput, type UseOptions } from "./passkey"
import { pinInput } from "./pin"

/** A passkey's answer is about a kilobyte. Strangers may ask some of these. */
const maxBytes = 20_000

const name = z.string().trim().min(1).max(60)

/** There is nothing to tell but that it worked. */
export interface Done {
  ok: true
}

/** All that a page may know before anybody has unlocked it. */
export type AccessState =
  | { is: "signed_out"; setUpOpen: boolean }
  /** `null` when there is no MPIN. */
  | { is: "locked"; pinTriesLeft: number | null }
  | { is: "unlocked" }

export const accessContracts = {
  state: contract<AccessState>()({
    method: "GET",
    path: "/api/access/state",
    access: "open",
    input: z.object({}),
  }),
  startSetUp: contract<AddOptions>()({
    method: "POST",
    path: "/api/access/set-up/start",
    access: "open",
    input: z.object({ code: z.string().max(100) }),
    maxBytes,
  }),
  finishSetUp: contract<Done>()({
    method: "POST",
    path: "/api/access/set-up/finish",
    access: "open",
    input: z.object({ answer: addAnswerInput, name, timeZone }),
    maxBytes,
  }),
  startSignIn: contract<UseOptions>()({
    method: "POST",
    path: "/api/access/sign-in/start",
    access: "open",
    input: z.object({}),
    maxBytes,
  }),
  finishSignIn: contract<Done>()({
    method: "POST",
    path: "/api/access/sign-in/finish",
    access: "open",
    input: z.object({ answer: useAnswerInput, name }),
    maxBytes,
  }),
  startUnlock: contract<UseOptions>()({
    method: "POST",
    path: "/api/access/unlock/start",
    access: "device",
    input: z.object({}),
    maxBytes,
  }),
  finishUnlock: contract<Done>()({
    method: "POST",
    path: "/api/access/unlock/finish",
    access: "device",
    input: z.object({ answer: useAnswerInput }),
    maxBytes,
  }),
  unlockWithPin: contract<Done>()({
    method: "POST",
    path: "/api/access/unlock-pin",
    access: "device",
    input: z.object({ pin: pinInput }),
    maxBytes,
  }),
  lock: contract<Done>()({
    method: "POST",
    path: "/api/access/lock",
    access: "device",
    input: z.object({}),
    maxBytes,
  }),
  signOut: contract<Done>()({
    method: "POST",
    path: "/api/access/sign-out",
    access: "device",
    input: z.object({}),
    maxBytes,
  }),
  touch: contract<Done>()({
    method: "POST",
    path: "/api/access/touch",
    access: "unlocked",
    /** Milliseconds since the last touch, move, scroll or key. */
    input: z.object({ sinceTouch: z.int().nonnegative() }),
    maxBytes,
  }),
}
