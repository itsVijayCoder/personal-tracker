import type { WithTokens } from "@/modules/access/application"
import { days, LIMITS, minutes } from "@/modules/access/domain"

/**
 * No other Worker of the same account can set a cookie with this prefix. No script can read one,
 * and none of them comes along when another site sends a request.
 */
const names = { session: "__Host-session", grant: "__Host-grant" }
type Name = keyof typeof names

const shape = /^[\w-]{43}$/

/** The token in a cookie, or nothing if there is none that we could have made. */
export function tokenIn(request: Request, name: Name): string | null {
  const start = `${names[name]}=`
  const cookies = (request.headers.get("cookie") ?? "").split(";").map((one) => one.trim())
  const token = cookies.find((one) => one.startsWith(start))?.slice(start.length)
  return token !== undefined && shape.test(token) ? token : null
}

const cookie = (name: Name, token: string, lasts: number) =>
  `${names[name]}=${token}; Path=/; Max-Age=${lasts / 1000}; HttpOnly; Secure; SameSite=Lax`

/** The cookies that a use case asks for. A renewed session keeps the token that the request has. */
export function cookiesFor(
  request: Request,
  { session, grant }: Omit<WithTokens<unknown>, "answer">,
): string[] {
  const token = typeof session === "object" ? session.token : tokenIn(request, "session")
  return [
    ...(session === "end" ? [cookie("session", "", 0)] : []),
    ...(session !== undefined && session !== "end" && token !== null
      ? [cookie("session", token, days(LIMITS.sessionDays))]
      : []),
    ...(grant === undefined ? [] : [cookie("grant", grant.token, minutes(grant.minutes))]),
  ]
}
