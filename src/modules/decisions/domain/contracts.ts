import * as z from "zod"
import { contract } from "@/shared/contract"
import { dateKey } from "@/shared/date"

/** Longer than any card is quiet. */
export const longestQuiet = 366

const putOffInput = z.strictObject({
  key: z
    .string()
    .max(120)
    .regex(/^[a-z-]+(:[\w-]+)+$/, "This is no card."),
  /** The day on which it asks again. */
  until: dateKey,
})
export type PutOffInput = z.infer<typeof putOffInput>

export const decisionContracts = {
  /** "Not yet": the card is quiet until another day. */
  putOff: contract<{ changeId: string | null }>()({
    method: "POST",
    path: "/api/decisions/put-off",
    access: "unlocked",
    input: putOffInput,
  }),
}
