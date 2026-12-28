import * as z from "zod"
import { zeroOrMore } from "@/modules/money/domain"
import { contract } from "@/shared/contract"
import { timeZone } from "@/shared/date"
import { id } from "@/shared/id"
import type { MoneyStep } from "./money-steps"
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
  /** `pinTriesLeft` is `null` when there is no MPIN. `fingerprintFirst` is chosen in Settings. */
  | { is: "locked"; pinTriesLeft: number | null; fingerprintFirst: boolean }
  /** `missing` is the step of set-up that is still to do. */
  | { is: "unlocked"; missing: "pin" | "codes" | MoneyStep | null }

/** A step about money that is done, with what was chosen in it. Accounts and items are stored already. */
const moneyStepInput = z.discriminatedUnion("step", [
  z.object({ step: z.literal("accounts") }),
  z.object({ step: z.literal("income"), cushion: zeroOrMore }),
  z.object({ step: z.literal("usual"), payAccountId: id }),
  z.object({ step: z.literal("bills") }),
])
export type MoneyStepInput = z.infer<typeof moneyStepInput>

/** Shown once. `version` says which ones they are, for when somebody says that they are saved. */
export interface NewCodes {
  codes: string[]
  version: number
}

export interface PasskeyInList {
  id: string
  name: string
  lastUsedAt: number | null
}

export interface DeviceInList {
  id: string
  name: string
  lastUsedAt: number
  /** The one that asks. */
  current: boolean
}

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
  finishSetUp: contract<NewCodes>()({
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
  startRecovery: contract<AddOptions>()({
    method: "POST",
    path: "/api/access/recover/start",
    access: "open",
    input: z.object({ code: z.string().max(100) }),
    maxBytes,
  }),
  finishRecovery: contract<NewCodes>()({
    method: "POST",
    path: "/api/access/recover/finish",
    access: "open",
    input: z.object({ answer: addAnswerInput, name }),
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
  devices: contract<DeviceInList[]>()({
    method: "GET",
    path: "/api/access/devices",
    access: "unlocked",
    input: z.object({}),
  }),
  signOutDevice: contract<Done>()({
    method: "POST",
    path: "/api/access/sign-out-device",
    access: "unlocked",
    input: z.object({ id }),
    maxBytes,
  }),
  passkeys: contract<PasskeyInList[]>()({
    method: "GET",
    path: "/api/access/passkeys",
    access: "unlocked",
    input: z.object({}),
  }),
  startFresh: contract<UseOptions>()({
    method: "POST",
    path: "/api/access/fresh/start",
    access: "unlocked",
    input: z.object({}),
    maxBytes,
  }),
  finishFresh: contract<Done>()({
    method: "POST",
    path: "/api/access/fresh/finish",
    access: "unlocked",
    input: z.object({ answer: useAnswerInput }),
    maxBytes,
  }),
  setPin: contract<Done>()({
    method: "POST",
    path: "/api/access/set-pin",
    access: "fresh",
    input: z.object({ pin: pinInput }),
    maxBytes,
  }),
  startAddPasskey: contract<AddOptions>()({
    method: "POST",
    path: "/api/access/add-passkey/start",
    access: "unlocked",
    input: z.object({}),
    maxBytes,
  }),
  addPasskey: contract<Done>()({
    method: "POST",
    path: "/api/access/add-passkey",
    access: "fresh",
    input: z.object({ answer: addAnswerInput, name }),
    maxBytes,
  }),
  removePasskey: contract<Done>()({
    method: "POST",
    path: "/api/access/remove-passkey",
    access: "fresh",
    input: z.object({ id }),
    maxBytes,
  }),
  newCodes: contract<NewCodes>()({
    method: "POST",
    path: "/api/access/new-codes",
    access: "fresh",
    input: z.object({}),
    maxBytes,
  }),
  codesSaved: contract<Done>()({
    method: "POST",
    path: "/api/access/codes-saved",
    access: "unlocked",
    input: z.object({ version: z.int() }),
    maxBytes,
  }),
  /** `isTaken` is false when the step was done before with another answer, which stays. */
  finishMoneyStep: contract<{ changeId: null; isTaken: boolean }>()({
    method: "POST",
    path: "/api/access/set-up/money",
    access: "unlocked",
    input: moneyStepInput,
    maxBytes,
  }),
}
