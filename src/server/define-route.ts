import type * as z from "zod"
import type { Access, Contract } from "@/shared/contract"
import { todayIn } from "@/shared/date"
import { AppError } from "@/shared/errors"
import { newId } from "@/shared/id"
import type { Context, UseCase } from "@/shared/use-case"
import { answer, answerError } from "./answers"
import { type Container, makeContainer } from "./container"
import { log } from "./log"

export interface Route {
  method: "GET" | "POST"
  path: string
  handle: (request: Request, env: Env) => Promise<Response>
}

const timeZone = "Asia/Kolkata"

/** There are no sessions yet, so whatever needs one is refused. */
function checkAccess(needed: Access, now: number): Context {
  if (needed !== "open") throw new AppError("signed_out", "Sign in first.")
  return {
    now,
    today: todayIn(now, timeZone),
    timeZone,
    deviceId: null,
    revision: 0,
    generation: 0,
  }
}

async function readInput(method: Route["method"], request: Request): Promise<unknown> {
  if (method === "GET") return Object.fromEntries(new URL(request.url).searchParams)
  try {
    return await request.json()
  } catch {
    throw new AppError("invalid", "The request could not be read. Try again.")
  }
}

function checkInput<I extends z.ZodType>(schema: I, input: unknown): z.output<I> {
  const checked = schema.safeParse(input)
  if (checked.success) return checked.data
  const fields = checked.error.issues.map(({ path, message }) => [path.join("."), message] as const)
  throw new AppError("invalid", "Something in the form is not right.", Object.fromEntries(fields))
}

/** Joins a contract to its use case. Everything every route must do happens here. */
export function defineRoute<I extends z.ZodType, O>(
  contract: Contract<I, O>,
  pick: (use: Container) => UseCase<z.output<I>, O>,
): Route {
  const { method, path, access, input } = contract
  return {
    method,
    path,
    async handle(request, env) {
      const use = makeContainer(env)
      const start = use.clock.now()
      const reference = newId()
      const finish = (response: Response, failure?: unknown) => {
        const ms = use.clock.now() - start
        log({ route: `${method} ${path}`, status: response.status, reference, ms }, failure)
        return response
      }
      try {
        const context = checkAccess(access, start)
        const result = await pick(use)(checkInput(input, await readInput(method, request)), context)
        return finish(answer(result))
      } catch (error) {
        return finish(answerError(error, reference), error)
      }
    },
  }
}
