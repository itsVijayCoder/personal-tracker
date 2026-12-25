import * as z from "zod"
import { contract } from "@/shared/contract"
import { timeZone } from "@/shared/date"
import { addAnswerInput, type AddOptions } from "./passkey"

/** A passkey's answer is about a kilobyte. Strangers may ask some of these. */
const maxBytes = 20_000

const name = z.string().trim().min(1).max(60)

/** There is nothing to tell but that it worked. */
export interface Done {
  ok: true
}

export const accessContracts = {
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
}
