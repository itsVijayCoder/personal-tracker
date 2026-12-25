import type * as z from "zod"

/** What a request must prove. `unlocked` is the normal one. */
export type Access = "open" | "device" | "unlocked" | "fresh"

/** One route, declared once: the server checks requests with it, the browser calls it with types. */
export interface Contract<I extends z.ZodType, O> {
  method: "GET" | "POST"
  path: `/api/${string}`
  access: Access
  input: I
  /** The largest body. Without it, 100 KB. */
  maxBytes?: number
  /** A type only, never set. */
  readonly _output?: O
}

/** Called twice, `contract<Result>()({ ... })`, so that the input type is still worked out. */
export const contract =
  <O>() =>
  <I extends z.ZodType>(declared: Omit<Contract<I, O>, "_output">): Contract<I, O> =>
    declared
