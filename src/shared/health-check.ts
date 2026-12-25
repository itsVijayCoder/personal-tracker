import * as z from "zod"
import { contract } from "./contract"

/** Is the app running, and does its database answer? Says nothing about anybody. */
export const healthCheck = contract<{ ok: true }>()({
  method: "GET",
  path: "/api/health",
  access: "open",
  input: z.object({}),
})
