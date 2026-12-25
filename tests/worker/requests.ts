import { env } from "cloudflare:workers"
import { openDatabase } from "../../src/platform/database/open"
import { readState } from "../../src/platform/database/state"
import type { AccessCheck } from "../../src/server/access"
import { type Container, makeContainer } from "../../src/server/container"
import type { Contract } from "../../src/shared/contract"
import { AppError, type ErrorCode } from "../../src/shared/errors"
import { contextOf } from "../helpers/context"

export const origin = env.APP_ORIGIN

/** Lets everybody in, with the revision that the database has at that moment. */
const letIn: AccessCheck = async () => contextOf(await readState(openDatabase(env)))

/** The real container for tests about something else than access, which let everybody in. */
export const signedIn = (): Container => ({ ...makeContainer(env), checkAccess: letIn })

/** The real container, for a device that the access check refuses. */
export const refused = (code: ErrorCode): Container => ({
  ...makeContainer(env),
  checkAccess: () => Promise.reject(new AppError(code, "Refused by the test.")),
})

/** The request that the browser's `call` makes, from the page of the app unless told otherwise. */
export function requestFor(
  { method, path }: Pick<Contract<never, unknown>, "method" | "path">,
  input: unknown,
  headers: Record<string, string> = { origin },
): Request {
  if (method === "GET") {
    const query = new URLSearchParams(input as Record<string, string>)
    return new Request(`${origin}${path}?${query.toString()}`, { headers })
  }
  const body = typeof input === "string" ? input : JSON.stringify(input)
  return new Request(`${origin}${path}`, { method, headers, body })
}
