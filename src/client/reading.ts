import { queryOptions } from "@tanstack/react-query"
import type * as z from "zod"
import type { Contract } from "@/shared/contract"
import { call } from "./api"
import { queryKeys } from "./query-keys"

/** What `useQuery` needs to read a route: `useQuery(reading(contract, input))`. */
export const reading = <I extends z.ZodType, O>(contract: Contract<I, O>, input: z.input<I>) =>
  queryOptions({
    queryKey: queryKeys.answer(contract, input),
    queryFn: () => call(contract, input),
  })
