import * as z from "zod"
import { entryInput } from "@/modules/money/domain"
import { dateKey } from "@/shared/date"
import { id } from "@/shared/id"

/** What somebody says about one date of an item. */
export const settleInput = z
  .strictObject({
    itemId: id,
    /** The day it was due, not the day it was paid. */
    date: dateKey,
    /** `reopened` is "not yet": from then on only a person can settle it. */
    result: z.enum(["paid", "skipped", "reopened"]),
    /** What really left or came. Without it, the amount and the day are those of the item. */
    entry: entryInput.optional(),
    /** Nobody typed the amount, so of a loan it must not be more than what is owed now. */
    asExpected: z.literal(true).optional(),
  })
  .refine(({ result, entry }) => result === "paid" || entry === undefined, {
    path: ["entry"],
    error: "Only what is paid has an entry.",
  })
export type SettleInput = z.infer<typeof settleInput>
