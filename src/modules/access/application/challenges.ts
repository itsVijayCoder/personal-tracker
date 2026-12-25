import { fromBase64Url, toBase64Url } from "@/shared/bytes"
import { AppError } from "@/shared/errors"
import { LIMITS, minutes } from "../domain"
import type { Secrets } from "./ports"

/** What a challenge was made for. It works for nothing else, and on no other device. */
export interface ChallengeFor {
  purpose: "set-up" | "recovery" | "add" | "sign-in" | "unlock" | "fresh"
  deviceId: string | null
}

const randomBytes = 32
const timeBytes = 8
const signedBytes = randomBytes + timeBytes
const macBytes = 32
const shape = new RegExp(`^[\\w-]{${((signedBytes + macBytes) * 4) / 3}}$`)

/** Purpose and device are signed and not sent: whoever checks the challenge knows them. */
async function sign(secrets: Pick<Secrets, "hmac">, bytes: Uint8Array, made: ChallengeFor) {
  const about = new TextEncoder().encode(`${made.purpose} ${made.deviceId ?? ""}`)
  return secrets.hmac("challenge", new Uint8Array([...bytes, ...about]))
}

/** Random bytes, the time they end, and a signature. Nothing is stored for it. */
export async function makeChallenge(
  secrets: Pick<Secrets, "hmac" | "random">,
  made: ChallengeFor,
  now: number,
): Promise<string> {
  const bytes = new Uint8Array(signedBytes)
  bytes.set(secrets.random(randomBytes))
  const ends = now + minutes(LIMITS.challengeMinutes)
  new DataView(bytes.buffer).setBigUint64(randomBytes, BigInt(ends))
  return toBase64Url(new Uint8Array([...bytes, ...(await sign(secrets, bytes, made))]))
}

/** Gives what `once` needs to spend the challenge, or refuses. It does not say what was wrong. */
export async function checkChallenge(
  secrets: Pick<Secrets, "hmac" | "hash" | "same">,
  challenge: string | null,
  wanted: ChallengeFor,
  now: number,
): Promise<{ challenge: string; once: { kind: "challenge"; key: string } }> {
  const refused = () => new AppError("rule", "This took too long. Try again.")
  if (challenge === null || !shape.test(challenge)) throw refused()

  const bytes = fromBase64Url(challenge)
  const signed = bytes.slice(0, signedBytes)
  const expected = toBase64Url(await sign(secrets, signed, wanted))
  if (!secrets.same(toBase64Url(bytes.slice(signedBytes)), expected)) throw refused()

  const ends = Number(new DataView(signed.buffer).getBigUint64(randomBytes))
  if (now >= ends) throw refused()
  return { challenge, once: { kind: "challenge", key: await secrets.hash(challenge) } }
}
