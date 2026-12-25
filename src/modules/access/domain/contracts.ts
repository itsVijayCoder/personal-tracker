import * as z from "zod"
import { contract } from "@/shared/contract"
import { timeZone } from "@/shared/date"
import { addAnswerInput, type AddOptions, useAnswerInput, type UseOptions } from "./passkey"

/** A passkey's answer is about a kilobyte. Strangers may ask some of these. */
const maxBytes = 20_000

const name = z.string().trim().min(1).max(60)

/** There is nothing to tell but that it worked. */
export interface Done {
  ok: true
}

/** All that a page may know before anybody has unlocked it. */
export type AccessState =
  { is: "signed_out"; setUpOpen: boolean } | { is: "locked" } | { is: "unlocked" }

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
}
