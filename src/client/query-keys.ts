import type * as z from "zod"
import type { Contract } from "@/shared/contract"

/** Where the cache keeps an answer. The path names the read, so no list of keys is needed. */
export const queryKeys = {
  answer: <I extends z.ZodType>({ path }: Contract<I, unknown>, input: z.input<I>) =>
    [path, input] as const,
}
