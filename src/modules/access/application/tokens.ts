import { toBase64Url } from "@/shared/bytes"
import type { Secrets } from "./ports"

const tokenBytes = 32

/** A new token for a cookie, and what the database keeps of it. */
export async function makeToken(secrets: Pick<Secrets, "hash" | "random">) {
  const token = toBase64Url(secrets.random(tokenBytes))
  return { token, tokenHash: await secrets.hash(token) }
}

/**
 * What a use case says that opens or closes something. Tokens stand beside the answer: the server
 * puts them into cookies that no script can read, and the page never sees them.
 */
export interface WithTokens<Answer> {
  answer: Answer
  /** A new token, 90 more days for the one that the request came with, or no session any more. */
  session?: { token: string } | "renew" | "end"
  grant?: { token: string; minutes: number }
}
