import * as z from "zod"
import { contract } from "@/shared/contract"
import { dateKey } from "@/shared/date"

/** Longer than any card is quiet. */
export const longestQuiet = 366

const quietCard = z.strictObject({
  key: z
    .string()
    .max(120)
    .regex(/^[a-z-]+(:[\w-]+)+$/, "This is no card."),
  /** The day on which it asks again. */
  until: dateKey,
  /** What it said is missing. It asks before that day once this has grown. */
  amount: z.int().positive().nullable(),
})

const putOffInput = z.strictObject({
  /** One answer can be about two cards that see the same thing. */
  cards: z
    .array(quietCard)
    .min(1)
    .max(3)
    .refine((all) => new Set(all.map(({ key }) => key)).size === all.length, "One card twice."),
})
export type PutOffInput = z.infer<typeof putOffInput>

export const decisionContracts = {
  /** "Not yet", "Got it" or "Keep it": cards that are quiet until another day. */
  putOff: contract<{ changeId: string | null }>()({
    method: "POST",
    path: "/api/decisions/put-off",
    access: "unlocked",
    input: putOffInput,
  }),
}
