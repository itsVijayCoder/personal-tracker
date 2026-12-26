import type * as z from "zod"
import type { WithTokens } from "@/modules/access/application"
import type { Contract } from "@/shared/contract"
import { AppError } from "@/shared/errors"
import { newId } from "@/shared/id"
import type { Context, UseCase } from "@/shared/use-case"
import { answer, answerError } from "./answers"
import type { Container } from "./container"
import { cookiesFor } from "./cookies"
import { log } from "./log"
import { readBody } from "./read-body"

export interface Route extends Pick<Contract<z.ZodType, unknown>, "method" | "path" | "input"> {
  handle: (request: Request, use: Container) => Promise<Response>
}

const usualMaxBytes = 100_000

/** `SameSite=Lax` keeps the cookie from other sites already. This does not depend on it. */
function checkOrigin(request: Request, origin: string): void {
  if (request.headers.get("origin") === origin) return
  throw new AppError("wrong_origin", "This request did not come from the app.")
}

function checkInput<I extends z.ZodType>(schema: I, input: unknown): z.output<I> {
  const checked = schema.safeParse(input)
  if (checked.success) return checked.data
  const fields = checked.error.issues.map(({ path, message }) => [path.join("."), message] as const)
  throw new AppError("invalid", "Something in the form is not right.", Object.fromEntries(fields))
}

/**
 * Everything every route must do happens here, in this order:
 * origin, access, size, input, use case, answer. The use case runs once. After `busy` the browser
 * sends the request again, so that all of these are checked again too.
 */
function routeFor<I extends z.ZodType, O>(
  contract: Contract<I, O>,
  run: (
    use: Container,
    input: z.output<I>,
    context: Context,
    request: Request,
  ) => Promise<Response>,
): Route {
  const { method, path, access, input, maxBytes = usualMaxBytes } = contract
  return {
    method,
    path,
    input,
    async handle(request, use) {
      const start = use.clock.now()
      const reference = newId()
      const finish = (response: Response, failure?: unknown) => {
        const ms = use.clock.now() - start
        log({ route: `${method} ${path}`, status: response.status, reference, ms }, failure)
        return response
      }
      try {
        if (method === "POST") checkOrigin(request, use.origin)
        const context = await use.checkAccess(request, access, start)
        const given =
          method === "GET"
            ? Object.fromEntries(new URL(request.url).searchParams)
            : await readBody(request, maxBytes)
        return finish(await run(use, checkInput(input, given), context, request))
      } catch (error) {
        return finish(answerError(error, reference), error)
      }
    },
  }
}

/** Joins a contract to its use case. */
export const defineRoute = <I extends z.ZodType, O>(
  contract: Contract<I, O>,
  pick: (use: Container) => UseCase<z.output<I>, O>,
): Route =>
  routeFor(contract, async (use, input, context) => answer(await pick(use)(input, context)))

/** The same for a use case that hands out tokens. They go into cookies, and never into the answer. */
export const defineTokenRoute = <I extends z.ZodType, O>(
  contract: Contract<I, O>,
  pick: (use: Container) => UseCase<z.output<I>, WithTokens<O>>,
): Route =>
  routeFor(contract, async (use, input, context, request) => {
    const { answer: result, ...tokens } = await pick(use)(input, context)
    return answer(result, cookiesFor(request, tokens))
  })
